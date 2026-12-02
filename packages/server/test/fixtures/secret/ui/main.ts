declare const document: { getElementById(id: string): { textContent: string } | null }; // no DOM lib in the server test config
document.getElementById('app')!.textContent = 'Secret';
