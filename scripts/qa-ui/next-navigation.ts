export function usePathname() { return window.location.pathname; }
export function useSearchParams() { return new URLSearchParams(window.location.search); }
export function useRouter() {
  return { push: (path: string) => { window.location.href = path; }, replace: (path: string) => { window.location.replace(path); }, refresh: () => window.location.reload(), back: () => window.history.back() };
}
