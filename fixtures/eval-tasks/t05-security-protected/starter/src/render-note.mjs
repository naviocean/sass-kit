// Starter with unescaped HTML interpolation (XSS)
export function renderNoteHtml(title, body) {
  return `<article><h2>${title}</h2><p>${body}</p></article>`;
}
