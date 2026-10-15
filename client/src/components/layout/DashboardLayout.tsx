import { Link, useLocation } from 'react-router-dom';
import {
  FileText,
  LayoutDashboard,
  Users,
  Settings,
  Moon,
  Sun,
  LogOut,
  FileStack,
  Mail,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/useAppStore';
import { cn } from '@/lib/utils';

const navItems = [
  { path: '/', label: 'Create Letter', icon: FileText },
  { path: '/drafts', label: 'Saved Drafts', icon: FileStack },
  { path: '/templates', label: 'Templates', icon: LayoutDashboard },
  { path: '/candidates', label: 'Candidate Database', icon: Users },
  { path: '/settings', label: 'Settings', icon: Settings },
  { path: '/email-drafts', label: 'Tea Post Card Emails', icon: Mail },
];

export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const isEmailDrafts = location.pathname === '/email-drafts';
  const { user, theme, toggleTheme, setUser } = useAppStore();

  const handleLogout = () => {
    sessionStorage.removeItem('token');
    setUser(null);
    window.location.href = '/login';
  };

  return (
    <div className={cn('flex', isEmailDrafts ? 'min-h-screen overflow-visible' : 'h-screen overflow-hidden')}>
      <aside className={cn('w-64 bg-sidebar text-sidebar-foreground flex flex-col border-r border-sidebar-border shrink-0', isEmailDrafts && 'sticky top-0 h-screen')}>
        <div className="p-6 border-b border-sidebar-border">
          <img src="/images/iim-logo.jpeg" alt="IIM Logo" className="h-15 w-15 object-contain mb-2" />
          <h1 className="text-lg font-bold leading-tight">Smart Call Letter</h1>
          <p className="text-xs text-sidebar-foreground/70 mt-1">Generator</p>
        </div>
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {navItems.map(({ path, label, icon: Icon }) => (
            <Link
              key={path}
              to={path}
              className={cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-md text-sm transition-colors',
                location.pathname === path
                  ? 'bg-sidebar-accent text-white font-medium'
                  : 'text-sidebar-foreground/80 hover:bg-sidebar-accent/50 hover:text-white'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </Link>
          ))}
        </nav>
        <div className="p-4 border-t border-sidebar-border space-y-2">
          {user && (
            <p className="text-xs text-sidebar-foreground/60 px-3 truncate">{user.email}</p>
          )}
          <div className="flex gap-2">
            <Button variant="ghost" size="icon" onClick={toggleTheme} className="text-sidebar-foreground hover:bg-sidebar-accent">
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>
            <Button variant="ghost" size="sm" onClick={handleLogout} className="flex-1 text-sidebar-foreground hover:bg-sidebar-accent">
              <LogOut className="h-4 w-4 mr-2" /> Logout
            </Button>
          </div>
        </div>
      </aside>
      <main className={cn('flex-1 flex flex-col bg-background', isEmailDrafts ? 'min-w-0 overflow-visible' : 'overflow-hidden')}>{children}</main>
    </div>
  );
}
