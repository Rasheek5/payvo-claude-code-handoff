export function Toast({ message }: { message: string | null }) {
  return message ? (
    <div className="pv-toast" role="status">
      {message}
    </div>
  ) : null;
}
