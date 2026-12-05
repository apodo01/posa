declare module 'react-native-websocket' {
  import * as React from 'react';
  interface WebSocketProps {
    url: string;
    onOpen?: () => void;
    onClose?: () => void;
    onError?: (e: any) => void;
    onMessage?: (e: any) => void;
    reconnect?: boolean;
    reconnectIntervalInMilliSeconds?: number;
    ref?: React.Ref<any>;
    [key: string]: any;
  }
  export default class WebSocket extends React.Component<WebSocketProps> {}
}
