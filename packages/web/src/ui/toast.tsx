export function Toast({ children }: { children: React.ReactNode }) {
  return (
    <div role="status" className="wg-toast">
      {children}
    </div>
  );
}
