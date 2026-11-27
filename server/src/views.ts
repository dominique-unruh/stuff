/** Server-rendered HTML pages (everything except the single-page app itself). */

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c]!);
}

interface PageOptions {
  title?: string;
  context: string;
  head?: string;
  nonce?: string;
}

const STYLE = `
  body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; margin: 0; background: #f5f5f5; color: #222; }
  main { max-width: 40rem; margin: 3rem auto; background: white; padding: 2rem; border-radius: 12px; box-shadow: 0 1px 4px rgba(0,0,0,.15); }
  h1 { margin-top: 0; }
  button, .button { font: inherit; padding: .5rem 1.2rem; border-radius: 6px; border: none; background: #1976d2; color: white; cursor: pointer; text-decoration: none; display: inline-block; }
  input[type=text], input[type=number], input[type=email] { font: inherit; padding: .4rem; }
  .note { color: #555; font-size: .9rem; }
  @media (max-width: 40rem) { main { margin: 0; border-radius: 0; } }
`;

export function page(body: string, opts: PageOptions): string {
  const title = opts.title ? `${escapeHtml(opts.title)} – Stuff: manage your things` : "Stuff: manage your things";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<link rel="icon" type="image/png" href="${escapeHtml(opts.context)}/favicon.png">
<style${opts.nonce ? ` nonce="${opts.nonce}"` : ""}>${STYLE}</style>
${opts.head ?? ""}
</head>
<body>
<main>
${body}
</main>
</body>
</html>`;
}

export function loginPage(opts: { context: string; googleClientId: string; csrf: string; nonce: string; devLogin: boolean; error?: string }): string {
  const head = `<script src="https://accounts.google.com/gsi/client" async defer nonce="${opts.nonce}"></script>
<script nonce="${opts.nonce}">
  function google_login_callback(response) {
    var form = document.getElementById("credential-form");
    form.elements["credential"].value = response.credential;
    form.submit();
  }
</script>`;
  const ctx = escapeHtml(opts.context);
  const body = `<h1>Sign in</h1>
${opts.error ? `<p style="color:#b00020"><b>${escapeHtml(opts.error)}</b></p>` : ""}
<p class="note">Note: Your username will be stored in a cookie and sent to the server in future requests.
Clear the cookies of this site to have the server forget you.</p>
<div id="g_id_onload" data-client_id="${escapeHtml(opts.googleClientId)}" data-context="signin" data-ux_mode="popup"
     data-callback="google_login_callback" data-auto_prompt="false"></div>
<div class="g_id_signin" data-type="standard" data-shape="pill" data-theme="outline" data-text="signin_with"
     data-size="large" data-logo_alignment="left"></div>
<form id="credential-form" method="post" action="${ctx}/login">
  <input type="hidden" name="csrf" value="${escapeHtml(opts.csrf)}">
  <input type="hidden" name="credential">
</form>
${opts.devLogin ? `<hr><h2>Development login</h2>
<form method="post" action="${ctx}/login/dev">
  <input type="hidden" name="csrf" value="${escapeHtml(opts.csrf)}">
  <label>Email: <input type="email" name="email" required id="dev-email"></label>
  <button type="submit" id="dev-login">Log in</button>
</form>` : ""}`;
  return page(body, { title: "Log in", context: opts.context, head, nonce: opts.nonce });
}

export function registerPage(opts: { context: string; user: string; csrf: string }): string {
  const body = `<h1>Register account</h1>
<p>Your account (${escapeHtml(opts.user)}) does not exist yet on our system.</p>
<p>By registering your account, you agree to the following:</p>
<ul>
  <li>Cookies will be stored on your system to maintain basic app functionality. (E.g., login-state.)</li>
  <li>This app is maintained in my free-time on a best effort basis. No guarantees are made as to the security of your data, and as to the availability of this service.</li>
  <li>We do not directly share your data (email address, name, items registered in the database) with third parties, but we may store the database on third party cloud services and we have no control over their data handling.</li>
</ul>
<form method="post" action="${escapeHtml(opts.context)}/register">
  <input type="hidden" name="csrf" value="${escapeHtml(opts.csrf)}">
  <p><label><input name="agree" value="yes" type="checkbox" id="agree"> I agree.</label></p>
  <p><button type="submit" id="register">Create my account</button></p>
</form>`;
  return page(body, { title: "Register", context: opts.context });
}

export function messagePage(opts: { context: string; title: string; message: string; link?: [string, string] }): string {
  const body = `<h1>${escapeHtml(opts.title)}</h1>
<p>${escapeHtml(opts.message)}</p>
${opts.link ? `<p><a class="button" href="${escapeHtml(opts.link[0])}">${escapeHtml(opts.link[1])}</a></p>` : ""}`;
  return page(body, { title: opts.title, context: opts.context });
}

export interface QrSheetOptions {
  template?: string;
  count?: number;
  size?: number;
}

export const QR_MAX_SIZE = 1000;
export const QR_MAX_COUNT = 1000;

export function qrSheetPage(opts: { context: string; options: QrSheetOptions; codes: string[]; error?: string }): string {
  const ctx = escapeHtml(opts.context);
  const o = opts.options;
  const size = o.size ?? 150;
  const images = opts.codes.map(code =>
    `<img class="qr" width="${size}" height="${size}" src="${ctx}/qrcode?size=${size}&amp;content=${encodeURIComponent(code)}" alt="${escapeHtml(code)}">`).join("\n");
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>QR code sheet – Stuff</title>
<link rel="icon" type="image/png" href="${ctx}/favicon.png">
<style>
  body { font-family: system-ui, sans-serif; }
  .qr { margin: 0; }
  @media print { form { display: none; } }
</style>
</head>
<body>
<form method="get" action="${ctx}/qrsheet">
  <p>Generates a printable sheet of random QR codes (to stick onto boxes etc.). <code>XXX</code> in the template is replaced by a random string.</p>
  <p><label>Template: <input type="text" name="template" value="${escapeHtml(o.template ?? "XXX")}"></label></p>
  <p><label>Count: <input type="number" name="count" min="1" max="${QR_MAX_COUNT}" value="${o.count ?? 200}"></label></p>
  <p><label>Size (pixels): <input type="number" name="size" min="20" max="${QR_MAX_SIZE}" value="${size}"></label></p>
  <p><button type="submit">Generate</button> <a href="${ctx}/">Back to the app</a></p>
  ${opts.error ? `<h2>${escapeHtml(opts.error)}</h2>` : ""}
</form>
${images}
</body>
</html>`;
}
