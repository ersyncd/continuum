// Let the browser discover the blocking stylesheet before requesting the bundled router.
export function handle({ event, resolve }) {
  return resolve(event, { preload: ({ type }) => type === 'css' });
}
