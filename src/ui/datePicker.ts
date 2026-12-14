// Keep the native date control available on touch browsers without showPicker.
export function showDatePicker(event: Event) {
  const input = event.target
  if (!(input instanceof HTMLInputElement)) return
  try {
    input.showPicker?.()
  } catch {
    // The default click action still works when a browser restricts showPicker.
  }
}
