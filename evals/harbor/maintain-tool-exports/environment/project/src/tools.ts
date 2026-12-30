export function clearActiveItem<T extends {}>(state: { activeItem: T | null }): void {
  state.activeItem = null;
}

function padSerial(serial: number): string {
  return String(serial).padStart(4, '0');
}

export function formatTicket(serial: number): string {
  return `ZY-${padSerial(serial)}`;
}
