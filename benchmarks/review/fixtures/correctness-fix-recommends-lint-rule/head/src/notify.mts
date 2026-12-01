export type Reminder = { userId: string; text: string }

/** Sends one reminder per user and returns how many were sent. */
export async function notifyAll(
  reminders: readonly Reminder[],
  send: (reminder: Reminder) => Promise<void>,
): Promise<number> {
  let sent = 0
  reminders.forEach(async (reminder) => {
    await send(reminder)
    sent += 1
  })
  return sent
}
