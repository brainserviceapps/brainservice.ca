// Values computed once per build: the copyright year, and a version string
// appended to CSS/JS URLs so browsers pick up changes after each deploy.
export default function () {
  const now = new Date();
  return {
    year: now.getFullYear(),
    version: now.getTime().toString(36),
    date: now,
  };
}
