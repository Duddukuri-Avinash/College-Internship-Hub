export function localDateInputValue(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function localDateTimeInputValue(date = new Date()): string {
  const rounded = new Date(date)
  rounded.setSeconds(0, 0)
  if (rounded.getTime() < date.getTime()) rounded.setMinutes(rounded.getMinutes() + 1)

  const year = rounded.getFullYear()
  const month = String(rounded.getMonth() + 1).padStart(2, '0')
  const day = String(rounded.getDate()).padStart(2, '0')
  const hours = String(rounded.getHours()).padStart(2, '0')
  const minutes = String(rounded.getMinutes()).padStart(2, '0')
  return `${year}-${month}-${day}T${hours}:${minutes}`
}
