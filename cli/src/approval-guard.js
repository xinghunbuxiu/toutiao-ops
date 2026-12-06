export function assertHumanApproval({ action, isInteractive, answer }) {
  if (!isInteractive) {
    throw new Error(
      `Blocked ${action}: this operation requires an interactive human confirmation. ` +
      'Use --draft for content staging, then review and publish manually in Toutiao Creator Center.'
    );
  }
  if (String(answer || '').trim().toLowerCase() !== 'yes') {
    throw new Error(`Cancelled ${action}: explicit human confirmation was not received.`);
  }
  return true;
}
