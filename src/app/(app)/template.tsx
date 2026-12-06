/** Re-mounted on every navigation (unlike the layout): each page comes in with a short rise. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="ry-page-enter flex min-w-0 flex-1 flex-col">{children}</div>;
}
