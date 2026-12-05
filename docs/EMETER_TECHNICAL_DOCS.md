# Emeter App Technical Documentation

## Overview

The **Emeter App** is the main lottery/ticketing application that serves as the central broadcasting system for the lottery management ecosystem. It works in conjunction with **apodo-b** (Device B), a receiver application that displays lottery results and ticket information on secondary devices.

## Purpose

The Emeter App manages:
- Lottery ticket generation and validation
- Random number generation for lottery draws
- Real-time broadcasting of results to connected receiver devices
- Live ticket entry processing and display

## Core Functionality Requirements

### 1. Lottery Management System

#### Ticket Generation
- Generate unique ticket IDs for each lottery entry
- Support multiple ticket types with different pricing
- Implement secure random number generation for ticket numbers

#### Ticket Validation
- Validate scanned tickets against the lottery database
- Determine win/loss status based on lottery results
- Calculate payout amounts for winning tickets

#### Random Number Generation
- Generate random numbers for lottery draws
- Support multiple lottery formats (e.g., 6-number draws)
- Ensure cryptographically secure random number generation

### 2. Real-time Broadcasting System

#### Message Types
The Emeter App must broadcast three types of messages:

**Scan Result Messages**
```typescript
{
  type: 'scanResult',
  ticketId?: string,
  message?: string, // Result text shown on both devices
  isWin?: boolean | null,
  payout?: number, // in DH (Dirhams)
  at: number       // epoch timestamp in milliseconds
}
```

**Random Number Messages**
```typescript
{
  type: 'randomNumber',
  number: string,  // generated number as string
  at: number       // epoch timestamp in milliseconds
}
```

**Live Input Messages**
```typescript
{
  type: 'liveInput',
  items: [
    {
      number: string,
      price: number,
      isComplete?: boolean
    }
  ],
  partialData?: {
    numbers: string[],
    prices: string[],
    selectedCell?: { row: number; col: number }
  },
  at: number // epoch timestamp in milliseconds
}
```

### 3. Communication Protocols

#### Socket.IO Broadcasting (Primary)
- **Port**: 8080 (WebSocket)
- **Protocol**: Socket.IO v4.7.2+
- **Channel Support**: Default channel 'default' (configurable)
- **Heartbeat**: Send heartbeat every 30 seconds
- **Connection Parameters**:
  - `deviceId`: Unique identifier for receiver devices
  - `channel`: Broadcast channel name

#### HTTP API (Fallback)
- **Port**: 3000
- **Protocol**: RESTful HTTP/HTTPS
- **Endpoints**:
  - `GET /broadcast` - Get latest broadcast messages
  - `GET /broadcast/:channel` - Get messages for specific channel
  - `POST /broadcast` - Send new broadcast message (admin only)

#### WebSocket Alternative
- **Port**: 8080
- **Protocol**: Native WebSocket (alternative to Socket.IO)
- **Message Format**: JSON strings matching broadcast payload structure

## Technical Specifications

### Server Requirements

#### Backend Technologies
- **Runtime**: Node.js 16+
- **Framework Options**:
  - Express.js with Socket.IO
  - NestJS with Socket.IO
  - Fastify with Socket.IO
  - Native Node.js with `ws` library

#### Dependencies
```json
{
  "socket.io": "^4.7.2",
  "express": "^4.18.0",
  "ws": "^8.14.0",
  "cors": "^2.8.5"
}
```

### Network Configuration

#### Port Management
- **Primary**: Port 8080 (Socket.IO/WebSocket)
- **Fallback**: Port 3000 (HTTP API)
- **Firewall**: Both ports must be open for incoming connections
- **Network**: Both devices must be on the same local network

#### IP Address Discovery
The Emeter App must provide its local IP address for receiver configuration:
- Windows: `ipconfig` command
- Linux/macOS: `ifconfig` or `ip addr show` command
- Common formats: `192.168.x.x`, `10.0.x.x`

### Message Broadcasting Logic

#### Trigger Points
The app should broadcast messages when:

1. **Random Number Generation**:
   - After generating lottery numbers
   - When manual draw is triggered
   - At scheduled intervals

2. **Ticket Scanning**:
   - When a ticket barcode/QR code is scanned
   - After validating ticket against database
   - When calculating win/loss results

3. **Live Input Processing**:
   - As users enter lottery numbers
   - When ticket entries are completed
   - On partial data updates

#### Channel Management
- Support multiple broadcast channels
- Default channel: 'default'
- Allow channel-specific broadcasting
- Channel isolation for different lottery sessions

## Integration with apodo-b Receiver App

### Connection Establishment
1. Emeter App starts broadcasting servers
2. apodo-b configures connection with Emeter App's IP address
3. apodo-b connects via Socket.IO or HTTP
4. Real-time message reception begins

### Testing Integration
1. Start Emeter App servers
2. Launch apodo-b on target device
3. Send test messages from Emeter App
4. Verify reception in apodo-b interface

### Error Handling
- Handle receiver disconnections gracefully
- Implement reconnection logic in receiver app
- Provide fallback HTTP polling when WebSocket fails
- Log connection events for debugging

## Development Guidelines

### Code Structure
```
emeter-app/
├── server/
│   ├── socketio.js          # Socket.IO broadcast server
│   ├── websocket.js         # Alternative WebSocket server
│   └── http.js              # HTTP API server
├── models/
│   ├── ticket.js            # Ticket data models
│   └── lottery.js           # Lottery configuration
├── services/
│   ├── broadcastService.js  # Message broadcasting logic
│   ├── lotteryService.js    # Lottery game logic
│   └── validationService.js # Ticket validation
└── utils/
    └── randomGenerator.js   # Secure random number generation
```

### Security Considerations
- Implement input validation for all broadcast messages
- Use secure random number generation (crypto.randomBytes)
- Validate ticket authenticity before broadcasting results
- Implement rate limiting for broadcast endpoints

### Performance Optimization
- Use connection pooling for database operations
- Implement message queuing for high-frequency broadcasts
- Cache frequently accessed lottery configurations
- Optimize JSON serialization for broadcast messages

## Deployment Requirements

### Environment Setup
1. **Node.js 16+** installed on deployment machine
2. **Network Configuration**:
   - Static IP address recommended
   - Port forwarding if needed for external access
   - Firewall rules for ports 8080 and 3000

### Installation Process
```bash
# Install dependencies
npm install socket.io express cors ws

# Start broadcast servers
node server-socketio.js    # Primary Socket.IO server
node server-ws.js          # Alternative WebSocket server
node server-http.js        # HTTP API server
```

### Monitoring and Logging
- Log all broadcast events with timestamps
- Monitor connection counts and health
- Implement error tracking for failed broadcasts
- Provide admin interface for server management

## API Reference

### Socket.IO Events

#### Client → Server
- `connection`: New receiver connects
- `heartbeat`: Receiver heartbeat (every 30s)
- `disconnect`: Receiver disconnects

#### Server → Client
- `broadcast`: Send message to all connected receivers
  ```typescript
  socket.emit('broadcast', messagePayload);
  ```

### HTTP Endpoints

#### GET /broadcast
Returns latest broadcast messages
**Response**:
```json
{
  "messages": [
    {
      "type": "randomNumber",
      "number": "123456",
      "at": 1699123456789
    }
  ],
  "channel": "default"
}
```

#### POST /broadcast
Send new broadcast message (admin only)
**Request Body**:
```json
{
  "type": "scanResult",
  "ticketId": "TICKET-123",
  "message": "Ticket Raba7: 100.50 DH",
  "isWin": true,
  "payout": 100.50,
  "channel": "default"
}
```

## Troubleshooting

### Common Issues

#### "No Connection" in apodo-b
- Verify Emeter App servers are running
- Check IP address configuration in apodo-b
- Ensure firewall allows connections on ports 8080/3000
- Verify both devices are on same network

#### "Messages Not Received"
- Check server logs for broadcast events
- Verify message format matches expected structure
- Ensure channel names match between apps
- Check for JavaScript errors in server console

#### "Connection Timeout"
- Implement proper heartbeat mechanism
- Check network stability
- Verify server isn't overloaded
- Implement reconnection logic

## Future Enhancements

### Scalability Features
- Support for multiple simultaneous lottery sessions
- Horizontal scaling for high connection counts
- Redis adapter for Socket.IO clustering

### Advanced Features
- Real-time analytics dashboard
- Message history persistence
- Push notifications for critical events
- Admin panel for broadcast management

### Security Enhancements
- JWT-based authentication for broadcast endpoints
- Rate limiting and DDoS protection
- Message encryption for sensitive data
- Audit logging for compliance

## Support and Maintenance

### Regular Tasks
- Monitor server performance and connection counts
- Update dependencies for security patches
- Test integration with receiver app after updates
- Backup message history and configuration

### Debugging Tools
- Enable debug logging in development
- Implement health check endpoints
- Create test scripts for message broadcasting
- Monitor network traffic for troubleshooting

This documentation provides the complete technical specification for the Emeter App to function correctly with the apodo-b receiver application. The Emeter App serves as the central broadcasting hub, while apodo-b displays the information on secondary devices in real-time.
