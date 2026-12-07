// The 404 page, in the dashboard's own style. Shown for an address no page
// answers and for a sidebar page the signed-in person may not open
// (config/pages.json): to them the page simply does not exist.

export default function NotFound() {
  return (
    <div className="page placeholder-page">
      <div className="placeholder-card">
        <div className="placeholder-kicker">404</div>
        <h1 className="placeholder-title">Page not found</h1>
        <p className="placeholder-text">There is no page at this address, or it is not one you can open. Use the sidebar to get back to your dashboard.</p>
      </div>
    </div>
  );
}
