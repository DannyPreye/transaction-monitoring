import Link from "next/link";
import { count } from "@/lib/money";
import { moment } from "@/lib/time";
import type { Arrival, SourceEmail } from "@/server/records";

const Place = ({ a, linked }: { a: Arrival; linked: boolean }) => (
  <>
    {linked ? (
      <Link className="link" href={`/import/${a.importId}`}>
        {a.fileName}
      </Link>
    ) : (
      <span className="font-medium">{a.fileName}</span>
    )}
    , email {a.position}
  </>
);
/** Which files an email came in, and every other time it turned up. */
export function Arrivals({ of, linked }: { of: SourceEmail; linked: boolean }) {
  const [first, ...again] = of.arrivals;
  if (!first) return null;
  return (
    <div className="grid gap-1.5">
      <p>
        Read from <Place a={first} linked={linked} />, imported {moment(first.importedAt)}
      </p>
      {again.length > 0 && (
        <details>
          <summary className="link w-fit">
            The same email came {count(again.length, "more time")} and was not counted again
          </summary>
          <ul className="mt-1.5 grid gap-1">
            {again.slice(0, 20).map((a) => (
              <li key={`${a.importId}:${a.position}`}>
                <Place a={a} linked={linked} />, {moment(a.importedAt)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
