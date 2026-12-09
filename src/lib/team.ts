const configuredName = process.env.NEXT_PUBLIC_TEAM_NAME?.trim();

export const teamName =
  configuredName && !/^your\s+high\s+school$/i.test(configuredName)
    ? configuredName.slice(0, 120)
    : "";
