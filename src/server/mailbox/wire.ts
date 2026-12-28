import { connect as openPlain, type Socket } from "node:net";
import { connect as openSecure } from "node:tls";
import { MailTrouble, type Wire } from "@/lib/imap";

/** The port for mail over a connection that is secure from the first byte. No other one is ever used. */
const PORT = 993,
  /** How long a server may stay silent. */ PATIENCE = 25_000;

/**
 * Calls a mail server. The connection is always encrypted, and the server has to prove its name with a certificate
 * before a password is sent. Only the tests can change that: MAILBOX_TEST_SERVER, "name address port", sends that one
 * name to a server on the same computer.
 */
export function dial(host: string): Promise<Wire> {
  const [name, address, port] = (process.env.MAILBOX_TEST_SERVER ?? "").split(" "),
    test = !!name && name === host;
  return new Promise((ready, failed) => {
    const got: Uint8Array[] = [];
    let over = false,
      waiting: (() => void) | null = null;
    const socket: Socket = test
        ? openPlain({ host: address, port: Number(port) })
        : openSecure({ host, port: PORT, servername: host, minVersion: "TLSv1.2" }),
      wake = () => {
        waiting?.();
        waiting = null;
      },
      end = (e?: Error) => {
        over = true;
        clearTimeout(slow);
        failed(new MailTrouble("unreachable", e?.message));
        wake();
      },
      slow = setTimeout(() => {
        socket.destroy();
        end(new Error("no answer"));
      }, 12_000);
    socket.on("data", (d: Uint8Array) => {
      got.push(d);
      wake();
    });
    socket.on("error", end);
    socket.on("close", () => end());
    socket.on("end", () => end());
    socket.once(test ? "connect" : "secureConnect", () => {
      clearTimeout(slow);
      ready({
        send: (bytes) => {
          if (!over) socket.write(bytes);
        },
        async next() {
          if (!got.length && !over) {
            let late: ReturnType<typeof setTimeout> | undefined;
            const heard = await Promise.race([
              new Promise<boolean>((done) => (waiting = () => done(true))),
              new Promise<boolean>((done) => (late = setTimeout(() => done(false), PATIENCE))),
            ]);
            clearTimeout(late);
            if (!heard) {
              socket.destroy();
              throw new MailTrouble("lost", "no answer");
            }
          }
          return got.shift() ?? null;
        },
        close: () => {
          over = true;
          socket.destroy();
        },
      });
    });
  });
}
