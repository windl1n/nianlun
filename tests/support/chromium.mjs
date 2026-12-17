import { existsSync } from 'node:fs'

const windowsChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
export const executablePath =
  process.env.CHROME_BIN || (existsSync(windowsChrome) ? windowsChrome : undefined)
