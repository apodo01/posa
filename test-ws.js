const WebSocket = require('ws');

const ws = new WebSocket('ws://localhost:8090');

ws.on('open', function open() {
  console.log('Connected to WebSocket server');
  ws.send(JSON.stringify({ type: 'test', value: 'Hello from test client', timestamp: Date.now(), deviceId: 'test-device' }));
});

ws.on('message', function incoming(data) {
  console.log('Received:', data.toString());
});

ws.on('close', function close() {
  console.log('Connection closed');
});

ws.on('error', function error(err) {
  console.error('Error:', err);
});
