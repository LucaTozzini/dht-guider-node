import { createHash } from "node:crypto";
import { EventEmitter } from "node:events";
import { createSocket } from "node:dgram";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type DHT from "bittorrent-dht";
import type { PeerAddress } from "bittorrent-dht";
import { afterEach, describe, expect, it } from "vitest";
import {
  GUIDER_KEY,
  GUIDER_KEY_STRING,
  announceGuider,
  findGuiders,
  guiderKey,
} from "../src/dht/discovery.js";
import { startNode } from "../src/dht/node.js";

// Fixed high ports for the local test net (startNode needs a real port).
const PORT_A = 50001;
const PORT_B = 50002;
const PORT_C = 50003;

/**
 * Whether this environment can send UDP at all. The sandbox blocks all
 * UDP sends (EPERM on loopback, EINVAL outside), so the live 3-node DHT
 * net cannot run there; the live test is skipped then (see below) and
 * the wrappers are covered by the mock-DHT tests instead.
 */
async function udpAvailable(): Promise<boolean> {
  const socket = createSocket("udp4");
  try {
    await new Promise<void>((resolve, reject) => {
      socket.bind(0, "127.0.0.1", (err) => (err ? reject(err) : resolve()));
    });
    return await new Promise<boolean>((resolve) => {
      socket.send("ping", 1, "127.0.0.1", (err) => resolve(!err));
    });
  } catch {
    return false;
  } finally {
    socket.close();
  }
}

const UDP_AVAILABLE = await udpAvailable();
if (!UDP_AVAILABLE) {
  console.warn(
    "Skipping live DHT test net: UDP sends are blocked in this environment.",
  );
}

let dir: string | undefined;
afterEach(() => (dir ? rm(dir, { recursive: true }) : undefined));

function destroy(dht: DHT): Promise<void> {
  return new Promise((resolve) => dht.destroy(() => resolve()));
}

/** Minimal fake DHT (an EventEmitter with announce/lookup stubbed). */
function fakeDht(): {
  emitter: EventEmitter;
  dht: DHT;
} {
  const emitter = new EventEmitter();
  const dht = emitter as unknown as DHT;
  return { emitter, dht };
}

describe("guiderKey", () => {
  it("is the stable 20-byte SHA-1 of the guider-v1 constant", () => {
    expect(GUIDER_KEY_STRING).toBe("guider-v1");
    expect(guiderKey()).toEqual(
      createHash("sha1").update("guider-v1").digest(),
    );
    expect(guiderKey().length).toBe(20);
    expect(guiderKey()).toEqual(guiderKey());
    expect(GUIDER_KEY).toEqual(guiderKey());
  });
});

describe("announceGuider", () => {
  it("announces the guider key with the given port", async () => {
    const { dht } = fakeDht();
    const announced: { infoHash: Buffer; port: number }[] = [];
    dht.announce = (infoHash, port, cb) => {
      announced.push({ infoHash: infoHash as Buffer, port: port ?? 0 });
      cb?.(null);
    };

    await announceGuider(dht, 6881);

    expect(announced).toEqual([{ infoHash: guiderKey(), port: 6881 }]);
  });

  it("rejects when the announce fails", async () => {
    const { dht } = fakeDht();
    dht.announce = (_infoHash, _port, cb) => {
      cb?.(new Error("no nodes to query"));
    };

    await expect(announceGuider(dht, 6881)).rejects.toThrow(
      "no nodes to query",
    );
  });
});

describe("findGuiders", () => {
  it("looks up the guider key and returns the peers found", async () => {
    const { emitter, dht } = fakeDht();
    const lookedUp: Buffer[] = [];
    dht.lookup = ((infoHash: Buffer, cb?: () => void) => {
      lookedUp.push(infoHash);
      setImmediate(() => {
        const peerA: PeerAddress = { host: "127.0.0.1", port: PORT_A };
        const peerB: PeerAddress = { host: "127.0.0.1", port: PORT_B };
        emitter.emit("peer", peerA, infoHash);
        emitter.emit("peer", peerB, infoHash);
        // A peer for a different key must be ignored.
        emitter.emit(
          "peer",
          { host: "127.0.0.1", port: 9999 },
          Buffer.alloc(20, 0x01),
        );
        cb?.();
      });
      return () => {};
    }) as DHT["lookup"];

    const found = await findGuiders(dht, { timeoutMs: 5_000, maxPeers: 10 });

    expect(lookedUp).toEqual([guiderKey()]);
    expect(found).toEqual([
      { host: "127.0.0.1", port: PORT_A },
      { host: "127.0.0.1", port: PORT_B },
    ]);
  });
});

describe.skipIf(!UDP_AVAILABLE)("guider discovery on a local test net", () => {
  it("two guiders announce, client lookup returns both endpoints", async () => {
    dir = await mkdtemp(join(tmpdir(), "gn-discovery-"));
    const stateA = join(dir, "a.json");
    const stateB = join(dir, "b.json");
    const stateC = join(dir, "c.json");

    // Node A is the seed (no bootstrap); B and C bootstrap from A.
    const a = await startNode({
      port: PORT_A,
      stateFile: stateA,
      bootstrap: false,
    });
    const b = await startNode({
      port: PORT_B,
      stateFile: stateB,
      bootstrap: [`127.0.0.1:${PORT_A}`],
    });
    const c = await startNode({
      port: PORT_C,
      stateFile: stateC,
      bootstrap: [`127.0.0.1:${PORT_A}`],
    });
    try {
      await announceGuider(a, PORT_A);
      await announceGuider(b, PORT_B);

      // DHT announce/lookup on a 3-node net can need a second attempt.
      const endpoints = new Set<string>();
      for (let attempt = 0; attempt < 3 && endpoints.size < 2; attempt++) {
        const found = await findGuiders(c, {
          timeoutMs: 10_000,
          maxPeers: 10,
        });
        for (const peer of found) endpoints.add(`${peer.host}:${peer.port}`);
      }

      expect([...endpoints].sort()).toEqual([
        `127.0.0.1:${PORT_A}`,
        `127.0.0.1:${PORT_B}`,
      ]);
    } finally {
      await Promise.all([destroy(a), destroy(b), destroy(c)]);
    }
  }, 60_000);
});
