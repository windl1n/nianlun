export const nianlunWebClientId =
  '7777-placeholder.apps.googleusercontent.com'

export const validGoogleId = (value: string) =>
  value.length <= 256 && /^\d+(?:-[a-zA-Z0-9_-]+)?\.apps\.googleusercontent\.com$/.test(value)
