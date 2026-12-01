export async function onRequest({ request }) {
  const countryCode = request.cf?.country;
  const countryName = countryCode && countryCode !== "XX"
    ? new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode)
    : null;
  return Response.json(
    {
      countryName: countryName || null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
