export interface LetterContent {
  title: string;
  intro: string;
  button?: string; // only in a letter with a link
  note: string;
}

const PAGE = '#090909';
const CARD = '#141414';
const LINE = '#2a2a2a';
const TEXT = '#ffffff';
const SOFT = '#a3a5a6';
const LIME = '#D5FE64';
// The same address in every letter: it must not tell who opened one
const LOGO = 'https://serverscope.org/logo-email.png';

// Tables and inline styles only: mail programs drop <style>, flex and web fonts.
// The texts are our own constants and the link is a URL with a base64url code,
// so nothing here needs escaping.
export function letterHtml(
  { title, intro, button, note }: LetterContent,
  link: string,
): string {
  const linkHtml = `
    <table role="presentation" cellpadding="0" cellspacing="0" align="center"><tr>
      <td bgcolor="${LIME}" style="background:${LIME};border-radius:22px">
        <a href="${link}" style="display:inline-block;padding:13px 28px;font-size:16px;font-weight:600;color:#000000;text-decoration:none">${button}</a>
      </td></tr></table>
    <p style="margin:24px 0 0;font-size:13px;line-height:1.5;font-weight:400;color:${SOFT}">Button does not work? Open this link:<br>
      <a href="${link}" style="color:${LIME};word-break:break-all">${link}</a></p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="dark">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:${PAGE}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${PAGE}" style="background:${PAGE}">
<tr><td align="center" style="padding:32px 12px;font-family:Inter,Arial,Helvetica,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px">
  <tr><td align="center" style="padding-bottom:10px">
    <img src="${LOGO}" width="48" height="48" alt="" style="display:block;margin:0 auto;border:0"></td></tr>
  <tr><td align="center" style="padding-bottom:20px;font-size:20px;font-weight:600;color:${TEXT}">Serverscope</td></tr>
  <tr><td bgcolor="${CARD}" style="background:${CARD};border:1px solid ${LINE};border-radius:20px;padding:32px 28px;text-align:center">
    <h1 style="margin:0 0 12px;font-size:24px;line-height:1.3;font-weight:600;color:${TEXT}">${title}</h1>
    <p style="margin:0${link && ' 0 24px'};font-size:16px;line-height:1.5;font-weight:400;color:${SOFT}">${intro}</p>${link && linkHtml}
  </td></tr>
  <tr><td align="center" style="padding:20px 16px 0;font-size:13px;line-height:1.5;font-weight:400;color:${SOFT}">${note}</td></tr>
  </table>
</td></tr></table>
</body>
</html>
`;
}
