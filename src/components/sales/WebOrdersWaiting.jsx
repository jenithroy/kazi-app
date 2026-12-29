/**
 * Sales: the orders that came from a website (paid there, or made from a lead) and have not been sent to production yet
 * (lib/webOrders.js, `isHeld`). A row opens the order's card; the button sends it on.
 */
export default function WebOrdersWaiting({ orders, canSend, sending, onOpen, onSend }) {
  return (
    <section className="sl-web" aria-label="New from the website">
      <h2>New from the website · {orders.length}</h2>
      <ul>
        {orders.map((o) => (
          <li key={o.id}>
            <button type="button" className="sl-web-open" onClick={() => onOpen(o.id)}>
              <b>{o.orderId}</b> {[o.customerName, o.styleName, Number(o.quantity) > 0 ? `${o.quantity} pcs` : ""].filter(Boolean).join(" · ")}
            </button>
            {canSend && (
              <button type="button" className="kb-btn kb-btn--primary" disabled={sending === o.id} onClick={() => onSend(o)}>
                {sending === o.id ? "Sending…" : "Send to production"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
