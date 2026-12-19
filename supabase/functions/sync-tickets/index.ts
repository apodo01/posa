// @ts-nocheck — Supabase Edge Function (Deno runtime)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isValidCode(value: unknown): value is string {
  return typeof value === 'string' && /^(001|00[2-9]|0[1-9][0-9])$/.test(value);
}

function isValidUserCode(value: unknown): value is string {
  return typeof value === 'string' && /^(00[2-9]|0[1-9][0-9])$/.test(value);
}

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i += 1) {
    diff |= left.charCodeAt(i) ^ right.charCodeAt(i);
  }
  return diff === 0;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}

async function verifyAdminPin(
  supabaseAdmin: ReturnType<typeof createClient>,
  pin: string,
): Promise<{ ok: boolean; status: number; error?: string }> {
  const configuredHash = Deno.env.get('ADMIN_PIN_HASH')?.trim() ?? '';
  const configuredPin = Deno.env.get('ADMIN_PIN')?.trim() ?? '';

  if (configuredHash) {
    const parts = configuredHash.split(':');
    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return { ok: false, status: 500, error: 'Invalid server ADMIN_PIN_HASH format' };
    }
    const computed = await sha256Hex(`${parts[0]}:${pin}`);
    return constantTimeEqual(computed.toLowerCase(), parts[1].toLowerCase())
      ? { ok: true, status: 200 }
      : { ok: false, status: 401, error: 'Invalid admin PIN' };
  }

  if (configuredPin) {
    return constantTimeEqual(pin, configuredPin)
      ? { ok: true, status: 200 }
      : { ok: false, status: 401, error: 'Invalid admin PIN' };
  }

  // Fallback: check if code '001' was provisioned in public.users
  const { data: adminRow, error } = await supabaseAdmin
    .from('users')
    .select('pin_salt, pin_hash, is_active')
    .eq('code', '001')
    .eq('is_active', true)
    .maybeSingle();

  if (error) {
    return { ok: false, status: 500, error: error.message };
  }
  if (!adminRow?.pin_salt || !adminRow?.pin_hash) {
    return { ok: false, status: 503, error: 'Admin PIN is not configured on the server' };
  }

  const computed = await sha256Hex(`${adminRow.pin_salt}:${pin}`);
  return constantTimeEqual(computed.toLowerCase(), adminRow.pin_hash.toLowerCase())
    ? { ok: true, status: 200 }
    : { ok: false, status: 401, error: 'Invalid admin PIN' };
}

async function verifyCaller(
  supabaseAdmin: ReturnType<typeof createClient>,
  code: string,
  pin: string,
): Promise<{ ok: boolean; status: number; error?: string; user?: Record<string, unknown> }> {
  if (!isValidCode(code)) {
    return { ok: false, status: 400, error: 'Invalid user code' };
  }
  if (typeof pin !== 'string') {
    return { ok: false, status: 401, error: 'PIN is required' };
  }
  if (code === '001' && !/^\d{8}$/.test(pin)) {
    return { ok: false, status: 401, error: 'Invalid admin PIN' };
  }
  if (code !== '001' && !/^\d{4}$/.test(pin)) {
    return { ok: false, status: 401, error: 'Invalid PIN' };
  }

  // Check rate-limit lock before verifying
  let verified = false;
  let verifyError = 'Invalid PIN';
  let verifyStatus = 401;
  let userProfile: Record<string, unknown> | undefined;

  if (code === '001') {
    const adminCheck = await verifyAdminPin(supabaseAdmin, pin);
    verified = adminCheck.ok;
    verifyStatus = adminCheck.status;
    verifyError = adminCheck.error ?? 'Invalid admin PIN';
  } else {
    const { data: user, error } = await supabaseAdmin
      .from('users')
      .select('code, pin_salt, pin_hash, user_name, phone, is_active, sync_version')
      .eq('code', code)
      .eq('is_active', true)
      .maybeSingle();

    if (error) {
      return { ok: false, status: 500, error: error.message };
    }
    if (!user?.pin_salt || !user?.pin_hash) {
      verifyStatus = 401;
      verifyError = 'Invalid user code or PIN';
    } else {
      const computed = await sha256Hex(`${user.pin_salt}:${pin}`);
      verified = constantTimeEqual(computed.toLowerCase(), user.pin_hash.toLowerCase());
      if (verified) {
        userProfile = {
          code: user.code,
          user_name: user.user_name,
          phone: user.phone,
          is_active: user.is_active,
          sync_version: user.sync_version,
        };
      }
    }
  }

  if (verifyStatus === 503 || verifyStatus === 500) {
    return { ok: false, status: verifyStatus, error: verifyError };
  }

  const { data: allowed, error: limitError } = await supabaseAdmin.rpc('record_ticket_sync_pin_attempt', {
    p_user_code: code,
    p_succeeded: verified,
  });

  if (limitError) {
    return { ok: false, status: 500, error: limitError.message };
  }

  if (!allowed) {
    return {
      ok: false,
      status: verified ? 429 : 401,
      error: verified ? 'Too many failed PIN attempts. Try again later.' : verifyError,
    };
  }

  return { ok: true, status: 200, user: userProfile };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: 'Server configuration error' }, 500);
  }

  let body: Record<string, any>;
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body' }, 400);
  }

  const action = body?.action;
  const code = body?.code;
  const pin = body?.pin;

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const auth = await verifyCaller(supabaseAdmin, code, pin);
  if (!auth.ok) {
    return jsonResponse({ error: auth.error }, auth.status);
  }

  try {
    switch (action) {
      case 'verify-user': {
        return jsonResponse({ success: true, user: auth.user ?? { code, is_active: true } });
      }

      case 'sync-users': {
        let query = supabaseAdmin
          .from('users')
          .select('code, user_name, phone, is_active, sync_version')
          .order('updated_at', { ascending: false });

        query = code === '001' ? query.neq('code', '001') : query.eq('code', code);

        const { data, error } = await query;
        if (error) return jsonResponse({ error: error.message }, 500);
        return jsonResponse({ users: data ?? [] });
      }

      case 'upsert-user': {
        if (code !== '001') {
          return jsonResponse({ error: 'Only admin 001 can manage users' }, 403);
        }
        const { userCode, salt, hash, userName, phone } = body;
        if (!isValidUserCode(userCode) || typeof salt !== 'string' || !salt || typeof hash !== 'string' || !hash) {
          return jsonResponse({ error: 'Invalid user payload' }, 400);
        }
        const { error } = await supabaseAdmin.from('users').upsert(
          {
            code: userCode,
            pin_salt: salt,
            pin_hash: hash,
            user_name: userName ?? null,
            phone: phone ?? null,
            is_active: true,
            sync_version: Math.floor(Date.now() / 1000),
          },
          { onConflict: 'code' },
        );
        if (error) return jsonResponse({ error: error.message }, 500);
        return jsonResponse({ success: true });
      }

      case 'deactivate-user': {
        if (code !== '001') {
          return jsonResponse({ error: 'Only admin 001 can remove users' }, 403);
        }
        const { userCode } = body;
        if (!isValidUserCode(userCode)) {
          return jsonResponse({ error: 'Invalid user code' }, 400);
        }
        const { error } = await supabaseAdmin
          .from('users')
          .update({ is_active: false })
          .eq('code', userCode);
        if (error) return jsonResponse({ error: error.message }, 500);
        return jsonResponse({ success: true });
      }

      case 'get-tickets': {
        const filters = body.filters ?? {};
        const limit = typeof filters.limit === 'number' && filters.limit > 0 && filters.limit <= 1000
          ? filters.limit
          : 1000;
        const offset = typeof filters.offset === 'number' && filters.offset >= 0 ? filters.offset : 0;

        let query = supabaseAdmin
          .from('tickets')
          .select('ticket_id, user_code, date, date_to, time, code, user_name, phone, numbers, prices, total, timestamp, qr_data')
          .order('timestamp', { ascending: false })
          .range(offset, offset + limit - 1);

        if (code !== '001') {
          query = query.eq('user_code', code).eq('code', code);
        } else if (typeof filters.ticketCode === 'string' && filters.ticketCode) {
          query = query.eq('code', filters.ticketCode);
        }

        if (typeof filters.ticketId === 'string' && filters.ticketId) {
          query = query.eq('ticket_id', filters.ticketId);
        }
        if (typeof filters.date === 'string' && filters.date) {
          // Match single-day tickets on that date AND tirage tickets whose
          // [date, date_to] range covers it (device-loss refetch path).
          query = query.or(
            `date.eq.${filters.date},and(date.lte.${filters.date},date_to.gte.${filters.date})`
          );
        }

        const { data, error } = await query;
        if (error) return jsonResponse({ error: error.message }, 500);
        return jsonResponse({ tickets: data ?? [] });
      }

      case 'create-ticket':
      case 'update-ticket': {
        const ticket = body.ticket;
        if (!ticket || typeof ticket.ticket_id !== 'string' || !ticket.ticket_id) {
          return jsonResponse({ error: 'Missing ticket payload' }, 400);
        }

        const requestedOwner = isValidCode(body.ownerCode) ? body.ownerCode : code;
        if (code !== '001' && requestedOwner !== code) {
          return jsonResponse({ error: 'Not authorized for this ticket owner' }, 403);
        }

        const ownerCode = code === '001' ? requestedOwner : code;
        const payload = {
          ticket_id: ticket.ticket_id,
          user_code: ownerCode,
          date: ticket.date,
          date_to: ticket.date_to ?? null,
          time: ticket.time ?? null,
          user_name: ticket.user_name ?? null,
          code: ownerCode,
          phone: ticket.phone ?? null,
          numbers: Array.isArray(ticket.numbers) ? ticket.numbers : [],
          prices: Array.isArray(ticket.prices) ? ticket.prices : [],
          total: Number(ticket.total) || 0,
          timestamp: Number(ticket.timestamp) || Date.now(),
          qr_data: ticket.qr_data ?? null,
        };

        if (action === 'create-ticket') {
          const { error } = await supabaseAdmin
            .from('tickets')
            .upsert(payload, { onConflict: 'ticket_id', ignoreDuplicates: true });
          if (error) return jsonResponse({ error: error.message }, 500);
          return jsonResponse({ success: true });
        }

        let updateQuery = supabaseAdmin
          .from('tickets')
          .update(payload)
          .eq('ticket_id', payload.ticket_id);

        if (code !== '001') {
          updateQuery = updateQuery.eq('user_code', code).eq('code', code);
        }

        const { data, error } = await updateQuery.select('ticket_id').maybeSingle();
        if (error) return jsonResponse({ error: error.message }, 500);
        if (!data) return jsonResponse({ error: 'Ticket not found for this user' }, 404);
        return jsonResponse({ success: true });
      }

      case 'delete-ticket': {
        const ticketId = body.ticketId;
        if (typeof ticketId !== 'string' || !ticketId) {
          return jsonResponse({ error: 'Missing ticketId' }, 400);
        }
        let deleteQuery = supabaseAdmin.from('tickets').delete().eq('ticket_id', ticketId);
        if (code !== '001') {
          deleteQuery = deleteQuery.eq('user_code', code).eq('code', code);
        }
        const { error } = await deleteQuery;
        if (error) return jsonResponse({ error: error.message }, 500);
        return jsonResponse({ success: true });
      }

      case 'update-agenda-settings': {
        if (code !== '001') {
          return jsonResponse({ error: 'Only admin 001 can modify agenda settings' }, 403);
        }
        const { error } = await supabaseAdmin
          .from('agenda_settings')
          .upsert(
            {
              id: 'default',
              settings: body.settings ?? {},
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'id' },
          );
        if (error) return jsonResponse({ error: error.message }, 500);
        return jsonResponse({ success: true });
      }

      case 'save-agenda-numbers': {
        if (code !== '001') {
          return jsonResponse({ error: 'Only admin 001 can modify agenda numbers' }, 403);
        }
        const rows = Array.isArray(body.rows) ? body.rows : [];
        if (rows.length > 0) {
          const { error } = await supabaseAdmin
            .from('agenda_numbers')
            .upsert(rows, { onConflict: 'date' });
          if (error) return jsonResponse({ error: error.message }, 500);
        }
        return jsonResponse({ success: true });
      }

      default:
        return jsonResponse({ error: 'Unsupported action' }, 400);
    }
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Unexpected server error' }, 500);
  }
});
