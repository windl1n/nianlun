import { z } from 'zod'

// Use the interpreter on all platforms, including static sites with a strict
// script policy. Avoid probing dynamic code execution during app startup.
z.config({ jitless: true })
export { z }
