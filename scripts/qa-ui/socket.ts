export function io() {
  const socket: any = { connected:false, on: () => socket, off: () => socket, emit: () => socket, disconnect: () => socket };
  return socket;
}
