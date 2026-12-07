// Settings › Access: who may open which page, as config/pages.json says
// (src/lib/pages.ts). Read-only: the owner edits the file, and the change
// applies on the next request without a restart. Admins always see every
// page, so the table is about the sales reps.

import { accessTable } from "@/lib/pages";

export default function AccessPanel() {
  const rows = accessTable();
  return (
    <>
      <p className="lead">
        Which pages a sales rep may open. Admins (config/users.json) always see every page. A page a rep may not open is left out of their sidebar and answers &ldquo;Page not found&rdquo; if they type its address.
      </p>
      <section className="card">
        <h2>Pages and who may open them</h2>
        <div className="scroll">
          <table className="table">
            <thead>
              <tr>
                <th>Page</th>
                <th>Address</th>
                <th>Roles</th>
                <th>Extra sign-in addresses</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>
                    <b>{r.label}</b>
                    <div className="note">{r.desc}</div>
                  </td>
                  <td>
                    <code>{r.key === "dashboard" ? "/ (admins) · /me (reps)" : r.path}</code>
                  </td>
                  <td>
                    {r.roles.map((role) => (
                      <span key={role} className={`pill ${role === "rep" ? "pill-ok" : "pill-neutral"}`} style={{ marginRight: 6 }}>
                        {role === "rep" ? "sales reps" : "admins"}
                      </span>
                    ))}
                    {r.roles.includes("rep") ? null : <span className="note">admins only</span>}
                  </td>
                  <td>{r.emails.length > 0 ? r.emails.join(", ") : <span className="note">none</span>}</td>
                  <td>
                    {r.featureOn === null ? null : r.featureOn ? (
                      <span className="pill pill-ok">INVOICES_ENABLED on</span>
                    ) : (
                      <span className="pill pill-warn" title="Set INVOICES_ENABLED=true on the host to turn invoices on; until then the page answers 404 for everyone.">
                        INVOICES_ENABLED off · hidden for everyone
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h2>How to grant a rep a page</h2>
        <p>
          Open <code>config/pages.json</code>. Each page has <code>roles</code> (who may open it by role) and <code>emails</code> (extra sign-in addresses). To let one rep use Ask AI, add their sign-in address (the <code>signInEmail</code> on their entry in <code>config/sales-reps.json</code>) under <code>askAi.emails</code>. To open a page to every rep, add <code>&quot;rep&quot;</code> to its <code>roles</code>. Save the file; it is read on the next request, no restart or deploy of code needed (on the host, the file ships with the app, so commit it and deploy). Addresses match ignoring upper/lower case. Nothing in this file touches Go High Level.
        </p>
      </section>
    </>
  );
}
