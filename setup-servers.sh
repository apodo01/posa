#!/bin/bash

# Cross-Device Communication Setup Script
# This script helps set up and run the WebSocket and HTTP servers for real-time communication

echo "🚀 Cross-Device Communication Setup"
echo "=================================="

# Check if Node.js is installed
if ! command -v node &> /dev/null; then
    echo "❌ Node.js is not installed. Please install Node.js first."
    exit 1
fi

# Check if npm is installed
if ! command -v npm &> /dev/null; then
    echo "❌ npm is not installed. Please install npm first."
    exit 1
fi

echo "✅ Node.js and npm found"

# Install dependencies if needed
if [ ! -d "node_modules" ]; then
    echo "📦 Installing dependencies..."
    npm init -y > /dev/null 2>&1
    npm install ws express cors > /dev/null 2>&1
    echo "✅ Dependencies installed"
else
    echo "✅ Dependencies already installed"
fi

echo ""
echo "🌐 Available Servers:"
echo "===================="

echo ""
echo "1️⃣  WebSocket Server (Real-time)"
echo "   File: server-ws.js"
echo "   Port: 8080"
echo "   Features:"
echo "   • Real-time bidirectional communication"
echo "   • Automatic reconnection support"
echo "   • Channel-based message routing"
echo "   • Device presence tracking"
echo ""
echo "   Usage: node server-ws.js"
echo "   Health: http://localhost:8080/health"
echo ""

echo "2️⃣  HTTP Server (Polling)"
echo "   File: server-http.js"
echo "   Port: 3000"
echo "   Features:"
echo "   • RESTful API for broadcast messages"
echo "   • Persistent message storage"
echo "   • Timestamp-based synchronization"
echo "   • Simple server requirements"
echo ""
echo "   Usage: node server-http.js"
echo "   Health: http://localhost:3000/health"
echo "   Stats:  http://localhost:3000/stats"
echo ""

echo ""
echo "📱 React Native App Configuration:"
echo "=================================="

echo "In your React Native app (websoket.tsx screen):"
echo ""
echo "Option 1 - WebSocket (Real-time):"
echo "  • WebSocket URL: ws://YOUR_IP:8080/broadcast"
echo "  • HTTP URL: http://YOUR_IP:8080 (for health checks)"
echo ""
echo "Option 2 - HTTP Polling:"
echo "  • HTTP URL: http://YOUR_IP:3000"
echo ""
echo "Option 3 - Local Only (Demo):"
echo "  • No server needed - same device only"
echo ""

echo ""
echo "🔧 Quick Start:"
echo "==============="

echo "1. Start WebSocket Server:"
echo "   node server-ws.js"
echo ""
echo "2. Start HTTP Server (in another terminal):"
echo "   node server-http.js"
echo ""
echo "3. Configure in React Native app:"
echo "   • Open WebSocket screen"
echo "   • Configure transport method"
echo "   • Set server URLs"
echo ""
echo "4. Test cross-device communication:"
echo "   • Device A: Generate/send data"
echo "   • Device B: Open Receiver tab"
echo "   • Data should appear in real-time!"
echo ""

echo ""
echo "📋 Network Configuration:"
echo "========================="

echo "To connect devices on the same network:"
echo ""
echo "1. Find your computer's IP address:"
echo "   Linux/Mac: ifconfig | grep inet"
echo "   Windows: ipconfig"
echo ""
echo "2. Use your IP instead of 'localhost':"
echo "   WebSocket: ws://192.168.1.100:8080/broadcast"
echo "   HTTP: http://192.168.1.100:3000"
echo ""
echo "3. Make sure firewall allows these ports"
echo ""

echo ""
echo "🛠️  Development Tips:"
echo "===================="

echo "• Both servers support graceful shutdown (Ctrl+C)"
echo "• WebSocket server auto-cleans inactive clients"
echo "• HTTP server persists messages to disk"
echo "• Check server logs for debugging"
echo "• Use browser dev tools to test endpoints"
echo ""

echo ""
echo "🎯 Example Usage:"
echo "================"

echo "Device A (Emitter):"
echo "  • Open WebSocket screen"
echo "  • Set mode to 'Emitter'"
echo "  • Configure WebSocket transport"
echo "  • Generate random numbers or ticket data"
echo ""
echo "Device B (Receiver):"
echo "  • Open Receiver tab"
echo "  • Configure same transport settings"
echo "  • Data appears automatically!"
echo ""

echo ""
echo "🔍 Troubleshooting:"
echo "=================="

echo "❌ 'Connection refused':"
echo "   • Check if server is running"
echo "   • Verify IP address and ports"
echo "   • Check firewall settings"
echo ""
echo "❌ 'WebSocket connection failed':"
echo "   • Ensure WebSocket URL is correct"
echo "   • Check if port 8080 is open"
echo "   • Try HTTP transport as alternative"
echo ""
echo "❌ 'No data received':"
echo "   • Verify both devices use same channel"
echo "   • Check transport configuration"
echo "   • Confirm server is receiving data"
echo ""

echo ""
echo "✅ Setup Complete!"
echo "=================="

echo "Your cross-device communication system is ready!"
echo ""
echo "📚 Next steps:"
echo "1. Start the servers: node server-ws.js & node server-http.js"
echo "2. Configure your React Native app"
echo "3. Test with multiple devices"
echo ""
echo "Happy coding! 🚀"
