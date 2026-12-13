import { Sheet } from './Sheet';

/** A message-only checkout page (unknown link, landing). */
export function Notice({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <Sheet>
      <div className="co-body">
        <div className="result-wrap">
          <div className="result-icon icon-expired">{icon}</div>
          <h1 className="result-title">{title}</h1>
          <p className="result-sub">{text}</p>
        </div>
      </div>
      <div className="co-footer">
        <div className="footer-security">
          <span className="footer-lock">🔒</span>Powered by Payvo
        </div>
      </div>
    </Sheet>
  );
}
