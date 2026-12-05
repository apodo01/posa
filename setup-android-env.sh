#!/bin/bash

# Set up Android SDK environment variables
export ANDROID_HOME=$HOME/Android/Sdk
export PATH=$PATH:$ANDROID_HOME/platform-tools
export PATH=$PATH:$ANDROID_HOME/emulator
export PATH=$PATH:$ANDROID_HOME/tools/bin

echo "Android SDK environment variables set up:"
echo "ANDROID_HOME=$ANDROID_HOME"
echo ""
echo "Checking adb version:"
adb version
echo ""
echo "Checking for connected devices:"
adb devices
echo ""
echo "To use these environment variables in your current terminal session, run:"
echo "source setup-android-env.sh"