import { formatTicket } from './tools';

export function ticketLabel(ticket: { serial: number; title: string }): string {
  return `${formatTicket(ticket.serial)} ${ticket.title}`;
}
