// What the letter rests on, shown beside it so a person can check it: each fact with the words it was quoted from and the page that has
// them, who the letter is for and where that came from, and the postal address and where it came from.
import { ExtLink } from "./bits";
import { addressLines, hostPath, recipientName } from "./lettersMeta";

const RECIPIENT_SOURCE = {
  website: "Named on their website.",
  companies_house: "Their only active director on Companies House.",
  prospect: "From the prospect's details.",
};

// The words on the page that name the person or print the address, kept with them when the research found them (not every source has them).
const quoteOf = (item) => (typeof item?.quote === "string" ? item.quote.trim() : "");

export default function LetterEvidence({ letter }) {
  const { facts, recipient, address, pages } = letter;
  const lines = addressLines(address);

  return (
    <div className="otr-let-evidence">
      <section aria-labelledby={`${letter.id}-facts`}>
        <h3 id={`${letter.id}-facts`} className="otr-let-h">
          Facts it rests on
        </h3>
        {facts.length === 0 ? (
          <p className="otr-let-faint">None found that could be checked.</p>
        ) : (
          <ul className="otr-let-facts">
            {facts.map((fact, index) => (
              <li key={`${index}-${fact.quote ?? fact.fact ?? ""}`}>
                <span>{typeof fact.fact === "string" && fact.fact ? fact.fact : "A detail from their website"}</span>
                {typeof fact.quote === "string" && fact.quote && <blockquote className="otr-let-quote">“{fact.quote}”</blockquote>}
                {fact.url && <ExtLink href={fact.url}>Found word for word on {hostPath(fact.url)}</ExtLink>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby={`${letter.id}-to`}>
        <h3 id={`${letter.id}-to`} className="otr-let-h">
          Addressed to
        </h3>
        <p className="otr-let-p">
          {recipientName(letter)}
          {recipient?.role ? `, ${recipient.role}` : ""}
        </p>
        <p className="otr-let-faint">
          {recipient ? RECIPIENT_SOURCE[recipient.source] ?? "" : "No name was found, so it goes to the founder."}{" "}
          {recipient?.url && <ExtLink href={recipient.url}>{hostPath(recipient.url)}</ExtLink>}
        </p>
        {quoteOf(recipient) && <blockquote className="otr-let-quote">“{quoteOf(recipient)}”</blockquote>}
        {lines.length > 0 ? (
          <>
            <p className="otr-let-p">{lines.join(", ")}</p>
            {quoteOf(address) && <blockquote className="otr-let-quote">“{quoteOf(address)}”</blockquote>}
            {address?.url && (
              <ExtLink href={address.url}>
                {address.source === "companies_house" ? "Registered office on Companies House" : `Printed on ${hostPath(address.url)}`}
              </ExtLink>
            )}
          </>
        ) : (
          <p className="otr-let-faint">No usable postal address.</p>
        )}
      </section>

      {pages.length > 0 && (
        <details className="otr-let-details">
          <summary>Pages it read ({pages.length})</summary>
          <ul className="otr-let-pages-read">
            {pages.map((url) => (
              <li key={url}>
                <ExtLink href={url}>{hostPath(url)}</ExtLink>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
