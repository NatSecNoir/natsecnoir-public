// The corrections address is put together in the browser, so the page source holds no address for bots to collect.
for (const a of document.querySelectorAll("a.report-link")) {
  const { user, domain, subject } = a.dataset;
  a.href = `mailto:${user}@${domain}?subject=${encodeURIComponent(subject)}`;
  a.hidden = false;
}
