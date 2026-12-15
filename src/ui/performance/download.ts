export function download(name: string, data: Uint8Array | string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([typeof data === 'string' ? data : new Uint8Array(data)]));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
