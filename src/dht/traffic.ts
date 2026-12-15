import type DHT from "bittorrent-dht";

/** Running totals of the node's DHT (UDP) traffic. */
export interface TrafficCounts {
  /** KRPC queries we sent (lookups, announces, sampling, pings...). */
  queriesOut: number;
  /** UDP datagrams and bytes sent and received. */
  packetsOut: number;
  bytesOut: number;
  packetsIn: number;
  bytesIn: number;
}

/** The parts of bittorrent-dht's private k-rpc / k-rpc-socket we touch. */
interface RpcInternals {
  socket: {
    query: (...args: unknown[]) => unknown;
    socket: {
      send: (buf: Buffer, ...rest: unknown[]) => unknown;
      on(event: "message", cb: (msg: Buffer) => void): void;
    };
  };
}

/**
 * Count every query, datagram and byte the DHT node sends and receives,
 * by wrapping its UDP socket. Used for the overhead-per-update metric:
 * how much DHT traffic each catalogue update costs. Counts all traffic,
 * including answering other nodes' queries.
 */
export function countTraffic(dht: DHT): TrafficCounts {
  const counts: TrafficCounts = {
    queriesOut: 0,
    packetsOut: 0,
    bytesOut: 0,
    packetsIn: 0,
    bytesIn: 0,
  };
  const krpcSocket = (dht as unknown as { _rpc: RpcInternals })._rpc.socket;
  const udp = krpcSocket.socket;

  const query = krpcSocket.query.bind(krpcSocket);
  krpcSocket.query = (...args) => {
    counts.queriesOut++;
    return query(...args);
  };
  const send = udp.send.bind(udp);
  udp.send = (buf, ...rest) => {
    counts.packetsOut++;
    counts.bytesOut += buf.length;
    return send(buf, ...rest);
  };
  udp.on("message", (msg) => {
    counts.packetsIn++;
    counts.bytesIn += msg.length;
  });
  return counts;
}
