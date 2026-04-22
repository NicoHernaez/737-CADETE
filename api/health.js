module.exports = (req, res) => {
  res.status(200).json({
    ok: true,
    app: '737-cadete',
    ts: new Date().toISOString(),
  });
};
