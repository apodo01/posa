import { TicketItem } from '@/models/Ticket';
import React from 'react';

export interface Items {
    items: TicketItem[];
    onAddItem?: (item: TicketItem) => void;
    loading?: boolean;
    error?: string;
}
