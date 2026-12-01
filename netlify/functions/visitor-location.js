export default async (_req, context) => {
  const country = context?.geo?.country;
  return Response.json(
    {
      countryName: country?.name || null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
};
