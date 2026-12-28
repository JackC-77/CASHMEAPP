// Prova di funzionamento: apri /api/ping nel browser, deve mostrare {"ok":true,...}
module.exports = (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.statusCode = 200;
  res.end(JSON.stringify({ ok: true, node: process.version, fetch: typeof fetch }));
};
