import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { 
  BrowserRouter as Router, 
  Routes, 
  Route, 
  Navigate, 
  useNavigate,
  Link,
  useLocation,
  useParams
} from "react-router-dom";
import { io } from "socket.io-client";
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  signOut
} from "firebase/auth";
import { auth, googleProvider, isFirebaseConfigured } from "./lib/firebase";
import { 
  Database,
  Download,
  Upload,
  LayoutDashboard, 
  Megaphone, 
  ClipboardList, 
  Trophy, 
  User as UserIcon, 
  LogOut, 
  ShieldCheck,
  Plus,
  Trash2,
  Edit,
  CheckCircle,
  XCircle,
  ChevronRight,
  Medal,
  Sun,
  Moon,
  AlertTriangle,
  FileText,
  Bot,
  Sparkles,
  MessageCircle
} from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { motion, AnimatePresence } from "motion/react";
import ReactMarkdown from "react-markdown";

import { AIChatBot } from "./components/AIChatBot";
import { analyzeContent } from "./lib/gemini";

// --- Types ---
interface User {
  id: string;
  email: string;
  name: string;
  role: "leader" | "student";
  points: number;
  last_login?: string;
  isOnline?: boolean;
}

const formatDate = (dateStr: string | undefined | null, formatStr: string, options?: any) => {
  if (!dateStr) return "N/A";
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return "Data inválida";
  try {
    return format(date, formatStr, options);
  } catch (e) {
    return "Erro na data";
  }
};

interface Announcement {
  id: number;
  title: string;
  content: string;
  date: string;
  is_important: boolean;
  author_id: string;
}

interface Activity {
  id: number;
  title: string;
  description: string;
  deadline: string;
  points: number;
  subject?: string;
  pdf_data?: string;
  author_id: string;
}

const SUBJECTS = [
  "Produção de Monogástricos",
  "Língua Portuguesa e Redação",
  "Física",
  "Geografia",
  "Biologia",
  "Química",
  "Culturas Anuais",
  "Espanhol",
  "História",
  "Educação Física",
  "Colocação em Comum",
  "Sociologia",
  "Matemática",
  "Irrigação",
  "Topografia",
  "Estudos da Literatura e das Artes",
  "Agroecologia"
];

// --- Auth Context ---
interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: () => Promise<void>;
  logout: () => Promise<void>;
  demoLogin: (role: "leader" | "student", name?: string) => Promise<void>;
  isConnected: boolean;
}

const socket = io();

// --- Contexts ---
interface DataContextType {
  announcements: Announcement[];
  activities: Activity[];
  users: User[];
  refreshAnnouncements: () => void;
  refreshActivities: () => void;
  refreshUsers: () => void;
}

const DataContext = createContext<DataContextType | null>(null);

const DataProvider = ({ children }: { children: React.ReactNode }) => {
  const { user, isConnected } = useAuth();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [users, setUsers] = useState<User[]>([]);

  const refreshAnnouncements = useCallback(() => {
    fetch("/api/announcements").then(r => r.json()).then(setAnnouncements);
  }, []);

  const refreshActivities = useCallback(() => {
    fetch("/api/activities").then(r => r.json()).then(setActivities);
  }, []);

  const refreshUsers = useCallback(() => {
    fetch("/api/users").then(r => r.json()).then(setUsers);
  }, []);

  useEffect(() => {
    refreshAnnouncements();
    refreshActivities();
    refreshUsers();
  }, [refreshAnnouncements, refreshActivities, refreshUsers]);

  useEffect(() => {
    socket.on("announcements:updated", refreshAnnouncements);
    socket.on("activities:updated", refreshActivities);
    socket.on("users:updated", refreshUsers);
    socket.on("backup:restored", () => {
      window.location.reload();
    });

    return () => {
      socket.off("announcements:updated");
      socket.off("activities:updated");
      socket.off("users:updated");
      socket.off("backup:restored");
    };
  }, [refreshAnnouncements, refreshActivities, refreshUsers]);

  useEffect(() => {
    if (user && socket.connected) {
      socket.emit("user:identify", user.id);
    }
  }, [user, isConnected]);

  return (
    <DataContext.Provider value={{ 
      announcements, 
      activities, 
      users, 
      refreshAnnouncements, 
      refreshActivities, 
      refreshUsers 
    }}>
      {children}
    </DataContext.Provider>
  );
};

const useData = () => {
  const context = useContext(DataContext);
  if (!context) throw new Error("useData must be used within DataProvider");
  return context;
};

const AuthContext = createContext<AuthContextType | null>(null);

const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [isConnected, setIsConnected] = useState(socket.connected);

  useEffect(() => {
    const onConnect = () => setIsConnected(true);
    const onDisconnect = () => setIsConnected(false);

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setLoading(true);
      if (firebaseUser) {
        try {
          const res = await fetch("/api/auth/sync", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: firebaseUser.uid,
              email: firebaseUser.email,
              name: firebaseUser.displayName || "Estudante"
            }),
          });
          const data = await res.json();
          setUser(data);
        } catch (error) {
          console.error("Sync error:", error);
        }
      } else {
        // Check for persisted demo session
        try {
          const savedDemoUser = localStorage.getItem("demo_user");
          if (savedDemoUser) {
            const demoData = JSON.parse(savedDemoUser);
            const res = await fetch("/api/auth/sync", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(demoData),
            });
            const data = await res.json();
            setUser(data);
          } else {
            setUser(null);
          }
        } catch (e) {
          console.error("LocalStorage error:", e);
          setUser(null);
        }
      }
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const login = async () => {
    if (!isFirebaseConfigured) {
      alert("Configuração do Firebase ausente. Por favor, utilize o 'Modo Demo' ou configure as chaves no painel de segredos.");
      return;
    }
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error: any) {
      console.error("Login error:", error);
      alert("Erro ao entrar com Google: " + (error.message || "Verifique se as chaves do Firebase estão configuradas."));
    }
  };

  const demoLogin = async (role: "leader" | "student", customName?: string) => {
    const nameId = customName ? customName.toLowerCase().replace(/\s+/g, '-') : 'estudante';
    const demoUser = {
      id: role === "leader" ? "demo-leader" : `demo-student-${nameId}`,
      email: role === "leader" ? (process.env.LEADER_EMAIL || "vlp2@aluno.ifnmg.edu.br").toLowerCase() : `${nameId}@demo.com`,
      name: customName || (role === "leader" ? "Líder Admin" : "Estudante"),
    };

    try {
      const res = await fetch("/api/auth/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(demoUser),
      });
      const data = await res.json();
      setUser(data);
      try {
        localStorage.setItem("demo_user", JSON.stringify(demoUser));
      } catch (e) {}
    } catch (error) {
      console.error("Demo login error:", error);
      alert("Erro no login de demonstração.");
    }
  };

  const logout = async () => {
    try {
      localStorage.removeItem("demo_user");
    } catch (e) {}
    if (user?.id.startsWith("demo-")) {
      setUser(null);
    } else {
      await signOut(auth);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, demoLogin, isConnected }}>
      {children}
    </AuthContext.Provider>
  );
};

const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
};

// --- Components ---

const Navbar = () => {
  const { user, logout } = useAuth();
  const location = useLocation();

  const navItems = [
    { path: "/", icon: LayoutDashboard, label: "Mural" },
    { path: "/avisos", icon: Megaphone, label: "Avisos" },
    { path: "/atividades", icon: ClipboardList, label: "Atividades" },
    { path: "/ranking", icon: Trophy, label: "Ranking" },
    { path: "/usuarios", icon: UserIcon, label: "Usuários" },
  ];

  if (user?.role === "leader") {
    navItems.push({ path: "/admin", icon: ShieldCheck, label: "Painel Líder" });
  }

  return (
    <nav className="fixed bottom-0 left-0 right-0 bg-white dark:bg-zinc-950 border-t border-gray-100 dark:border-zinc-800 md:relative md:border-t-0 md:border-r md:w-64 md:h-screen p-4 flex md:flex-col justify-around md:justify-start gap-4 z-50 transition-colors duration-300">
      <div className="hidden md:block mb-8">
        <h1 className="text-xl font-bold text-emerald-600 flex items-center gap-2">
          <Medal className="w-6 h-6" />
          Mural da Sala
        </h1>
      </div>
      
      {navItems.map((item) => {
        const Icon = item.icon;
        const isActive = location.pathname === item.path;
        return (
          <Link
            key={item.path}
            to={item.path}
            className={`flex items-center gap-3 p-3 rounded-xl transition-all ${
              isActive 
                ? "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 font-medium" 
                : "text-gray-500 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-900"
            }`}
          >
            <Icon className="w-5 h-5" />
            <span className="hidden md:inline">{item.label}</span>
          </Link>
        );
      })}

      <div className="md:mt-auto flex md:flex-col gap-2">
        <Link
          to="/perfil"
          className={`flex items-center gap-3 p-3 rounded-xl transition-all ${
            location.pathname === "/perfil" 
              ? "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 font-medium" 
              : "text-gray-500 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-900"
          }`}
        >
          <UserIcon className="w-5 h-5" />
          <span className="hidden md:inline">Perfil</span>
        </Link>
        <button
          onClick={logout}
          className="flex items-center gap-3 p-3 rounded-xl text-red-500 hover:bg-red-50 dark:hover:bg-red-900/10 transition-all"
        >
          <LogOut className="w-5 h-5" />
          <span className="hidden md:inline">Sair</span>
        </button>
      </div>
    </nav>
  );
};

const Layout = ({ children }: { children: React.ReactNode }) => {
  return (
    <div className="min-h-screen bg-gray-50 dark:bg-zinc-950 flex flex-col md:flex-row transition-colors duration-300">
      <Navbar />
      <main className="flex-1 p-4 md:p-8 pb-24 md:pb-8 max-w-5xl mx-auto w-full overflow-y-auto">
        {children}
      </main>
      <AIChatBot />
    </div>
  );
};

// --- Pages ---

const LoginPage = () => {
  const { demoLogin, user, loading, isConnected } = useAuth();
  const navigate = useNavigate();
  const [showLeaderForm, setShowLeaderForm] = useState(false);
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [studentName, setStudentName] = useState("");

  useEffect(() => {
    if (user) navigate("/");
  }, [user, navigate]);

  const handleLeaderLogin = (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedEmail = email.toLowerCase();
    if (
      (normalizedEmail === "vlp2@aluno.ifnmg.edu.br" && password === "Gara6767?") ||
      (normalizedEmail === "jblc@aluno.ifnmg.edu.br" && password === "juliabal123")
    ) {
      demoLogin("leader");
    } else {
      alert("E-mail ou senha do Líder incorretos.");
    }
  };

  const handleStudentLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (studentName.trim().length < 3) {
      alert("Por favor, digite seu nome completo.");
      return;
    }
    demoLogin("student", studentName);
  };

  const clearCache = () => {
    try {
      localStorage.clear();
      window.location.reload();
    } catch (e) {
      alert("Não foi possível limpar o cache.");
    }
  };

  if (loading) return (
    <div className="min-h-screen bg-emerald-600 flex items-center justify-center">
      <motion.div 
        animate={{ rotate: 360 }}
        transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
        className="w-10 h-10 border-4 border-white border-t-transparent rounded-full"
      />
    </div>
  );

  return (
    <div className="min-h-screen bg-emerald-600 dark:bg-emerald-950 flex flex-col items-center justify-center p-4 transition-colors duration-300">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white dark:bg-zinc-900 p-8 rounded-3xl shadow-2xl max-w-md w-full text-center transition-colors duration-300"
      >
        <div className="bg-emerald-100 dark:bg-emerald-900/30 w-20 h-20 rounded-2xl flex items-center justify-center mx-auto mb-6">
          <Medal className="w-10 h-10 text-emerald-600 dark:text-emerald-400" />
        </div>
        <h1 className="text-3xl font-bold text-gray-900 dark:text-white mb-2">Mural da Sala</h1>
        <p className="text-gray-500 dark:text-zinc-400 mb-8">
          Acesse para acompanhar avisos e pontos da sua turma.
        </p>
        
        <div className="space-y-4">
          {!showLeaderForm && !showStudentForm ? (
            <div className="grid grid-cols-1 gap-3">
              <button
                onClick={() => setShowLeaderForm(true)}
                className="w-full bg-emerald-600 text-white p-4 rounded-2xl font-bold flex items-center justify-center gap-3 hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200 dark:shadow-none"
              >
                <ShieldCheck className="w-6 h-6" />
                Entrar como Líder
              </button>
              
              <button
                onClick={() => setShowStudentForm(true)}
                className="w-full bg-white dark:bg-zinc-800 border-2 border-emerald-100 dark:border-zinc-700 text-emerald-600 dark:text-emerald-400 p-4 rounded-2xl font-bold flex items-center justify-center gap-3 hover:bg-emerald-50 dark:hover:bg-zinc-700 transition-all"
              >
                <UserIcon className="w-6 h-6" />
                Entrar como Aluno
              </button>
            </div>
          ) : showLeaderForm ? (
            <form onSubmit={handleLeaderLogin} className="space-y-4 text-left">
              <div className="space-y-2">
                <label className="text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase">Identificação</label>
                <input 
                  type="email"
                  required
                  placeholder="Digite seu e-mail de acesso"
                  className="w-full p-4 rounded-2xl border-2 border-gray-100 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:border-emerald-500 outline-none transition-all"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <label className="text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase">Senha</label>
                <input 
                  type="password"
                  required
                  className="w-full p-4 rounded-2xl border-2 border-gray-100 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:border-emerald-500 outline-none transition-all"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2 pt-2">
                <button
                  type="submit"
                  className="w-full bg-emerald-600 text-white p-4 rounded-2xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200 dark:shadow-none"
                >
                  Confirmar Acesso
                </button>
                <button
                  type="button"
                  onClick={() => setShowLeaderForm(false)}
                  className="w-full text-gray-400 dark:text-zinc-500 text-sm font-bold py-2"
                >
                  Voltar
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleStudentLogin} className="space-y-4 text-left">
              <div className="space-y-2">
                <label className="text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase">Seu Nome Completo</label>
                <input 
                  type="text"
                  required
                  placeholder="Ex: João Silva"
                  className="w-full p-4 rounded-2xl border-2 border-gray-100 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:border-emerald-500 outline-none transition-all"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2 pt-2">
                <button
                  type="submit"
                  className="w-full bg-emerald-600 text-white p-4 rounded-2xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200 dark:shadow-none"
                >
                  Entrar no Mural
                </button>
                <button
                  type="button"
                  onClick={() => setShowStudentForm(false)}
                  className="w-full text-gray-400 dark:text-zinc-500 text-sm font-bold py-2"
                >
                  Voltar
                </button>
              </div>
            </form>
          )}
          
          <div className="mt-8 pt-6 border-t border-gray-100 dark:border-zinc-800">
            <div className="flex items-center justify-center gap-2 mb-4">
              <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-red-500 animate-pulse'}`}></div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                {isConnected ? 'Servidor Conectado' : 'Sem conexão com o servidor'}
              </span>
            </div>
            
            <button 
              onClick={clearCache}
              className="text-[10px] text-gray-400 hover:text-emerald-600 dark:text-zinc-600 dark:hover:text-emerald-400 font-bold uppercase tracking-widest transition-all"
            >
              Limpar Cache do App
            </button>
          </div>
        </div>
      </motion.div>
      
      <p className="mt-8 text-[11px] text-emerald-100/50 text-center max-w-xs leading-relaxed">
        Se estiver com problemas no login em dispositivos iOS, tente usar o botão "Limpar Cache" ou verifique se o modo privado está desativado.
      </p>
    </div>
  );
};

const Dashboard = () => {
  const { user } = useAuth();
  const { announcements, activities } = useData();
  const [status, setStatus] = useState<number[]>([]);

  useEffect(() => {
    if (user) {
      fetch("/api/activities/status", { headers: { "x-user-id": user.id } })
        .then(r => r.ok ? r.json() : [])
        .then(setStatus);
    }
  }, [user, activities]);

  return (
    <div className="space-y-8">
      <header className="flex justify-between items-center">
        <div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            Olá, {user?.name.split(' ')[0]}! 👋
            {user?.role === "leader" && (
              <span className="bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 text-[10px] px-2 py-0.5 rounded-full font-black uppercase tracking-wider">Líder</span>
            )}
          </h2>
          <p className="text-gray-500 dark:text-zinc-400">Bem-vindo ao mural da sua turma.</p>
        </div>
        <div className="bg-white dark:bg-zinc-900 p-4 rounded-2xl shadow-sm border border-gray-100 dark:border-zinc-800 text-center min-w-[120px] transition-colors duration-300">
          <span className="text-xs text-gray-400 dark:text-zinc-500 uppercase font-bold tracking-wider">Seus Pontos</span>
          <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400">{user?.points}</p>
        </div>
      </header>

      <div className="grid md:grid-cols-2 gap-6">
        <section className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-bold flex items-center gap-2 text-gray-900 dark:text-white">
              <Megaphone className="w-5 h-5 text-emerald-500" />
              Últimos Avisos
            </h3>
            <Link to="/avisos" className="text-sm text-emerald-600 dark:text-emerald-400 font-medium">Ver todos</Link>
          </div>
          <div className="space-y-3">
            {announcements.slice(0, 3).map(a => (
              <Link key={a.id} to={`/avisos/${a.id}`} className={`block p-4 rounded-2xl border shadow-sm transition-colors duration-300 ${a.is_important ? 'bg-red-50/50 dark:bg-red-900/10 border-red-100 dark:border-red-900/30 hover:border-red-200 dark:hover:border-red-900/50' : 'bg-white dark:bg-zinc-900 border-gray-100 dark:border-zinc-800 hover:border-emerald-200 dark:hover:border-emerald-900/40'}`}>
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-gray-800 dark:text-zinc-100">{a.title}</h4>
                  {a.is_important && <AlertTriangle className="w-3 h-3 text-red-500" />}
                </div>
                <p className="text-sm text-gray-500 dark:text-zinc-400 line-clamp-2 mt-1">{a.content}</p>
                <span className="text-[10px] text-gray-400 dark:text-zinc-500 mt-2 block uppercase font-bold">
                  {formatDate(a.date, "dd 'de' MMMM", { locale: ptBR })}
                </span>
              </Link>
            ))}
            {announcements.length === 0 && <p className="text-gray-400 dark:text-zinc-500 text-sm italic">Nenhum aviso no momento.</p>}
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex justify-between items-center">
            <h3 className="text-lg font-bold flex items-center gap-2 text-gray-900 dark:text-white">
              <ClipboardList className="w-5 h-5 text-emerald-500" />
              Próximas Atividades
            </h3>
            <Link to="/atividades" className="text-sm text-emerald-600 dark:text-emerald-400 font-medium">Ver todas</Link>
          </div>
          <div className="space-y-3">
            {activities.slice(0, 3).map(a => {
              const isDone = status.includes(a.id);
              return (
                <Link key={a.id} to={`/atividades/${a.id}`} className={`p-4 rounded-2xl border shadow-sm flex justify-between items-center transition-colors duration-300 ${isDone ? 'bg-gray-50/50 dark:bg-zinc-800/30 border-gray-100 dark:border-zinc-800 opacity-75' : 'bg-white dark:bg-zinc-900 border-gray-100 dark:border-zinc-800 hover:border-emerald-200 dark:hover:border-emerald-900/40'}`}>
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className={`font-bold ${isDone ? 'text-gray-500 dark:text-zinc-500' : 'text-gray-800 dark:text-zinc-100'}`}>{a.title}</h4>
                      {a.pdf_data && <FileText className="w-3 h-3 text-emerald-500" />}
                      {isDone && <CheckCircle className="w-3 h-3 text-emerald-500" />}
                    </div>
                    <p className="text-xs text-red-500 dark:text-red-400 font-medium mt-1 flex items-center gap-1">
                      Entrega: {formatDate(a.deadline, "dd/MM")}
                    </p>
                  </div>
                  <div className={`${isDone ? 'bg-gray-100 dark:bg-zinc-800 text-gray-400' : 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400'} px-3 py-1 rounded-full text-xs font-bold`}>
                    +{a.points} pts
                  </div>
                </Link>
              );
            })}
            {activities.length === 0 && <p className="text-gray-400 dark:text-zinc-500 text-sm italic">Nenhuma atividade pendente.</p>}
          </div>
        </section>
      </div>
    </div>
  );
};

const AnnouncementsPage = () => {
  const { user } = useAuth();
  const { announcements, refreshAnnouncements } = useData();
  const [views, setViews] = useState<number[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [newAviso, setNewAviso] = useState({ title: "", content: "", is_important: false });

  const fetchViews = () => {
    if (user) {
      fetch("/api/announcements/views", { headers: { "x-user-id": user.id } })
        .then(r => r.ok ? r.json() : [])
        .then(setViews)
        .catch(() => setViews([]));
    }
  };

  useEffect(() => { 
    fetchViews();
  }, [user, announcements]);

  const handleAdd = async () => {
    if (editingId) {
      await fetch(`/api/announcements/${editingId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "x-user-id": user!.id },
        body: JSON.stringify(newAviso),
      });
    } else {
      await fetch("/api/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": user!.id },
        body: JSON.stringify({ ...newAviso, author_id: user!.id }),
      });
    }
    setNewAviso({ title: "", content: "", is_important: false });
    setIsAdding(false);
    setEditingId(null);
    refreshAnnouncements();
  };

  const handleMarkAsRead = async (id: number) => {
    await fetch(`/api/announcements/${id}/view`, {
      method: "POST",
      headers: { "x-user-id": user!.id }
    });
    fetchViews();
  };

  const handleEdit = (a: Announcement) => {
    setNewAviso({ title: a.title, content: a.content, is_important: a.is_important });
    setEditingId(a.id);
    setIsAdding(true);
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Excluir este aviso?")) return;
    await fetch(`/api/announcements/${id}`, {
      method: "DELETE",
      headers: { "x-user-id": user!.id }
    });
    refreshAnnouncements();
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold flex items-center gap-3 text-gray-900 dark:text-white">
          <Megaphone className="w-7 h-7 text-emerald-500" />
          Avisos da Sala
        </h2>
        {user?.role === "leader" && (
          <button 
            onClick={() => {
              setNewAviso({ title: "", content: "", is_important: false });
              setEditingId(null);
              setIsAdding(true);
            }}
            className="bg-emerald-600 text-white px-4 py-2 rounded-xl flex items-center gap-2 font-medium hover:bg-emerald-700 transition-all"
          >
            <Plus className="w-5 h-5" />
            Novo Aviso
          </button>
        )}
      </div>

      <AnimatePresence>
        {isAdding && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-white dark:bg-zinc-900 p-6 rounded-3xl border-2 border-emerald-100 dark:border-emerald-900/30 shadow-sm space-y-4 overflow-hidden transition-colors duration-300"
          >
            <h3 className="font-bold text-emerald-600 dark:text-emerald-400">{editingId ? "Editar Aviso" : "Novo Aviso"}</h3>
            <input 
              placeholder="Título do aviso"
              className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
              value={newAviso.title}
              onChange={e => setNewAviso({...newAviso, title: e.target.value})}
            />
            <textarea 
              placeholder="Conteúdo do aviso..."
              className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none min-h-[120px]"
              value={newAviso.content}
              onChange={e => setNewAviso({...newAviso, content: e.target.value})}
            />
            <label className="flex items-center gap-3 cursor-pointer group">
              <div className="relative">
                <input 
                  type="checkbox" 
                  className="sr-only"
                  checked={newAviso.is_important}
                  onChange={e => setNewAviso({...newAviso, is_important: e.target.checked})}
                />
                <div className={`w-10 h-6 rounded-full transition-colors ${newAviso.is_important ? 'bg-red-500' : 'bg-gray-200 dark:bg-zinc-800'}`}></div>
                <div className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full transition-transform ${newAviso.is_important ? 'translate-x-4' : ''}`}></div>
              </div>
              <span className="text-sm font-bold text-gray-600 dark:text-zinc-400 group-hover:text-red-500 transition-colors">Marcar como Importante</span>
            </label>
            <div className="flex gap-2 justify-end">
              <button onClick={() => { setIsAdding(false); setEditingId(null); }} className="px-4 py-2 text-gray-500 dark:text-zinc-400 font-medium hover:text-gray-700 dark:hover:text-zinc-200 transition-all">Cancelar</button>
              <button onClick={handleAdd} className="bg-emerald-600 text-white px-6 py-2 rounded-xl font-bold hover:bg-emerald-700 transition-all">
                {editingId ? "Salvar Alterações" : "Publicar"}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid gap-4">
        {announcements.map(a => {
          const isRead = views.includes(a.id);
          return (
            <div key={a.id} className={`bg-white dark:bg-zinc-900 p-6 rounded-3xl border shadow-sm group transition-all duration-300 ${a.is_important ? 'border-red-200 dark:border-red-900/40 ring-1 ring-red-50 dark:ring-red-900/10' : (isRead ? 'border-gray-100 dark:border-zinc-800 opacity-75' : 'border-emerald-200 dark:border-emerald-900/40 ring-1 ring-emerald-50 dark:ring-red-900/10')}`}>
              <div className="flex justify-between items-start">
                <Link to={`/avisos/${a.id}`} className="flex-1 group/title">
                  <div className="flex items-center gap-2">
                    <h3 className={`text-xl font-bold transition-colors ${a.is_important ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-zinc-100 group-hover/title:text-emerald-600 dark:group-hover/title:text-emerald-400'}`}>{a.title}</h3>
                    {a.is_important && <AlertTriangle className="w-5 h-5 text-red-500" />}
                    {!isRead && <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse"></span>}
                  </div>
                  <span className="text-xs text-gray-400 dark:text-zinc-500 font-bold uppercase tracking-widest block mt-1">
                    {formatDate(a.date, "PPPP", { locale: ptBR })}
                  </span>
                  <p className="mt-4 text-gray-600 dark:text-zinc-400 whitespace-pre-wrap leading-relaxed line-clamp-3">{a.content}</p>
                </Link>
                <div className="flex gap-2">
                  {user?.role === "leader" ? (
                    <>
                      <button onClick={() => handleEdit(a)} className="text-gray-300 dark:text-zinc-600 hover:text-emerald-500 transition-all">
                        <Edit className="w-5 h-5" />
                      </button>
                      <button onClick={() => handleDelete(a.id)} className="text-gray-300 dark:text-zinc-600 hover:text-red-500 transition-all">
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </>
                  ) : (
                    !isRead && (
                      <button 
                        onClick={() => handleMarkAsRead(a.id)}
                        className="text-xs bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 px-3 py-1 rounded-full font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-all"
                      >
                        Marcar como lido
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const ActivitiesPage = () => {
  const { user } = useAuth();
  const { activities, refreshActivities } = useData();
  const [status, setStatus] = useState<number[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [newAct, setNewAct] = useState({ title: "", description: "", deadline: "", points: 10, subject: "", pdf_data: "" });

  const fetchStatus = () => {
    if (user) {
      fetch("/api/activities/status", { headers: { "x-user-id": user.id } })
        .then(r => r.ok ? r.json() : [])
        .then(setStatus)
        .catch(() => setStatus([]));
    }
  };

  useEffect(() => { 
    fetchStatus();
  }, [user, activities]);

  const handleAdd = async () => {
    const payload = {
      ...newAct,
      points: isNaN(newAct.points) ? 0 : newAct.points
    };

    if (editingId) {
      await fetch(`/api/activities/${editingId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "x-user-id": user!.id },
        body: JSON.stringify(payload),
      });
    } else {
      await fetch("/api/activities", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-user-id": user!.id },
        body: JSON.stringify({ ...payload, author_id: user!.id }),
      });
    }
    setNewAct({ title: "", description: "", deadline: "", points: 10, subject: "", pdf_data: "" });
    setIsAdding(false);
    setEditingId(null);
    refreshActivities();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.type !== "application/pdf") {
        alert("Por favor, selecione apenas arquivos PDF.");
        e.target.value = "";
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        alert("O arquivo deve ter no máximo 5MB.");
        e.target.value = "";
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        setNewAct({ ...newAct, pdf_data: event.target?.result as string });
      };
      reader.readAsDataURL(file);
    }
  };

  const handleToggleStatus = async (id: number) => {
    await fetch(`/api/activities/${id}/toggle-status`, {
      method: "POST",
      headers: { "x-user-id": user!.id }
    });
    fetchStatus();
  };

  const handleEdit = (a: Activity) => {
    setNewAct({ 
      title: a.title, 
      description: a.description, 
      deadline: a.deadline.split('T')[0], 
      points: a.points,
      subject: a.subject || "",
      pdf_data: a.pdf_data || ""
    });
    setEditingId(a.id);
    setIsAdding(true);
  };

  const handleDelete = async (id: number) => {
    if (!confirm("Excluir esta atividade?")) return;
    await fetch(`/api/activities/${id}`, {
      method: "DELETE",
      headers: { "x-user-id": user!.id }
    });
    refreshActivities();
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold flex items-center gap-3 text-gray-900 dark:text-white">
          <ClipboardList className="w-7 h-7 text-emerald-500" />
          Atividades
        </h2>
        {user?.role === "leader" && (
          <button 
            onClick={() => {
              setNewAct({ title: "", description: "", deadline: "", points: 10, subject: "", pdf_data: "" });
              setEditingId(null);
              setIsAdding(true);
            }}
            className="bg-emerald-600 text-white px-4 py-2 rounded-xl flex items-center gap-2 font-medium hover:bg-emerald-700 transition-all"
          >
            <Plus className="w-5 h-5" />
            Nova Atividade
          </button>
        )}
      </div>

      <AnimatePresence>
        {isAdding && (
          <motion.div 
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="bg-white dark:bg-zinc-900 p-6 rounded-3xl border-2 border-emerald-100 dark:border-emerald-900/30 shadow-sm space-y-4 overflow-hidden transition-colors duration-300"
          >
            <h3 className="font-bold text-emerald-600 dark:text-emerald-400">{editingId ? "Editar Atividade" : "Nova Atividade"}</h3>
            <input 
              placeholder="Título da atividade"
              className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
              value={newAct.title}
              onChange={e => setNewAct({...newAct, title: e.target.value})}
            />
            <textarea 
              placeholder="Descrição..."
              className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none min-h-[80px]"
              value={newAct.description}
              onChange={e => setNewAct({...newAct, description: e.target.value})}
            />
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase block mb-1">Matéria</label>
                <select 
                  className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                  value={newAct.subject}
                  onChange={e => setNewAct({...newAct, subject: e.target.value})}
                >
                  <option value="">Selecione uma matéria...</option>
                  {SUBJECTS.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase block mb-1">Prazo de Entrega</label>
                <input 
                  type="date"
                  className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                  value={newAct.deadline}
                  onChange={e => setNewAct({...newAct, deadline: e.target.value})}
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase block mb-1">Pontos</label>
              <input 
                type="number"
                className="w-full p-3 rounded-xl border border-gray-200 dark:border-zinc-800 dark:bg-zinc-800 dark:text-white focus:ring-2 focus:ring-emerald-500 outline-none"
                value={isNaN(newAct.points) ? "" : newAct.points}
                onChange={e => setNewAct({...newAct, points: parseInt(e.target.value)})}
              />
            </div>
            <div>
              <label className="text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase block mb-1">Anexo PDF (Opcional)</label>
              <div className="flex items-center gap-4">
                <input 
                  type="file"
                  accept=".pdf"
                  onChange={handleFileChange}
                  className="w-full p-2 text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded-full file:border-0 file:text-sm file:font-semibold file:bg-emerald-50 file:text-emerald-700 hover:file:bg-emerald-100"
                />
                {newAct.pdf_data && (
                  <button 
                    onClick={() => setNewAct({ ...newAct, pdf_data: "" })}
                    className="text-red-500 text-xs font-bold uppercase"
                  >
                    Remover
                  </button>
                )}
              </div>
            </div>
            <div className="flex gap-2 justify-end">
              <button onClick={() => { setIsAdding(false); setEditingId(null); }} className="px-4 py-2 text-gray-500 dark:text-zinc-400 font-medium hover:text-gray-700 dark:hover:text-zinc-200 transition-all">Cancelar</button>
              <button onClick={handleAdd} className="bg-emerald-600 text-white px-6 py-2 rounded-xl font-bold hover:bg-emerald-700 transition-all">
                {editingId ? "Salvar Alterações" : "Criar"}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="grid gap-4">
        {activities.map(a => {
          const isDone = status.includes(a.id);
          return (
            <div key={a.id} className={`p-6 rounded-3xl border shadow-sm flex flex-col md:flex-row justify-between gap-4 transition-all duration-300 ${isDone ? 'bg-gray-50/50 dark:bg-zinc-800/30 border-gray-100 dark:border-zinc-800 opacity-75' : 'bg-white dark:bg-zinc-900 border-gray-100 dark:border-zinc-800 hover:border-emerald-200 dark:hover:border-emerald-900/40'}`}>
              <Link to={`/atividades/${a.id}`} className="flex-1 group">
                <div className="flex items-center gap-3 mb-2">
                  <h3 className={`text-xl font-bold transition-colors ${isDone ? 'text-gray-400 dark:text-zinc-600' : 'text-gray-900 dark:text-zinc-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-400'}`}>{a.title}</h3>
                  {a.subject && (
                    <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${isDone ? 'bg-gray-100 dark:bg-zinc-800 text-gray-400' : 'bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400'}`}>
                      {a.subject}
                    </span>
                  )}
                  <span className={`${isDone ? 'bg-gray-100 dark:bg-zinc-800 text-gray-400' : 'bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400'} px-3 py-1 rounded-full text-xs font-black`}>
                    +{a.points} PTS
                  </span>
                  {a.pdf_data && <FileText className="w-4 h-4 text-emerald-500" />}
                  {isDone && <CheckCircle className="w-5 h-5 text-emerald-500" />}
                </div>
                <p className="text-gray-600 dark:text-zinc-400 text-sm mb-4 line-clamp-2">{a.description}</p>
                <div className="flex items-center gap-2 text-xs font-bold text-red-500 dark:text-red-400 uppercase">
                  <XCircle className="w-4 h-4" />
                  Prazo: {formatDate(a.deadline, "dd/MM/yyyy")}
                </div>
              </Link>
              <div className="flex items-center gap-2">
                {user?.role === "leader" ? (
                  <>
                    <Link 
                      to={`/admin/atividade/${a.id}`}
                      className="bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400 px-4 py-2 rounded-xl font-bold text-sm hover:bg-gray-200 dark:hover:bg-zinc-700 transition-all"
                    >
                      Gerenciar Pontos
                    </Link>
                    <button onClick={() => handleEdit(a)} className="p-2 text-gray-300 dark:text-zinc-600 hover:text-emerald-500 transition-all">
                      <Edit className="w-5 h-5" />
                    </button>
                    <button onClick={() => handleDelete(a.id)} className="p-2 text-gray-300 dark:text-zinc-600 hover:text-red-500 transition-all">
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </>
                ) : (
                  <button 
                    onClick={() => handleToggleStatus(a.id)}
                    className={`px-4 py-2 rounded-xl font-bold text-sm transition-all ${
                      isDone 
                        ? "bg-gray-100 dark:bg-zinc-800 text-gray-400 dark:text-zinc-500" 
                        : "bg-emerald-600 text-white hover:bg-emerald-700"
                    }`}
                  >
                    {isDone ? "Concluída" : "Marcar como concluída"}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const UsersPage = () => {
  const { users } = useData();
  const loading = false;

  const sortedUsers = [...users].sort((a: User, b: User) => {
    if (!a.last_login) return 1;
    if (!b.last_login) return -1;
    return new Date(b.last_login).getTime() - new Date(a.last_login).getTime();
  });

  if (loading) return (
    <div className="flex items-center justify-center py-20">
      <motion.div 
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
        className="w-10 h-10 border-4 border-emerald-600 border-t-transparent rounded-full"
      />
    </div>
  );

  return (
    <div className="space-y-8">
      <div className="text-center space-y-2">
        <h2 className="text-3xl font-black text-gray-900 dark:text-white flex items-center justify-center gap-3">
          <UserIcon className="w-8 h-8 text-emerald-500" />
          Usuários do App
        </h2>
        <p className="text-gray-500 dark:text-zinc-400">Todos que já acessaram o mural.</p>
      </div>

      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-sm overflow-hidden transition-colors duration-300">
        <div className="p-4 border-b border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-800/50 text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase tracking-widest grid grid-cols-12 gap-4">
          <div className="col-span-6">Usuário</div>
          <div className="col-span-3 text-center">Cargo</div>
          <div className="col-span-3 text-right">Último Acesso</div>
        </div>
        {sortedUsers.map((u) => (
          <div key={u.id} className="grid grid-cols-12 gap-4 items-center p-4 border-b border-gray-50 dark:border-zinc-800 last:border-0 hover:bg-gray-50 dark:hover:bg-zinc-800/50 transition-colors">
            <div className="col-span-6 flex items-center gap-3">
              <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-900/30 rounded-full flex items-center justify-center text-emerald-600 dark:text-emerald-400 font-bold">
                {u.name.charAt(0)}
              </div>
              <div>
                <p className="font-bold text-gray-900 dark:text-zinc-100">{u.name}</p>
                <p className="text-xs text-gray-400 dark:text-zinc-500">{u.email}</p>
              </div>
            </div>
            <div className="col-span-3 text-center">
              <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-full ${u.role === 'leader' ? 'bg-emerald-100 text-emerald-600' : 'bg-gray-100 text-gray-500'}`}>
                {u.role === 'leader' ? 'Líder' : 'Aluno'}
              </span>
            </div>
            <div className="col-span-3 text-right">
              <p className="text-xs text-gray-500 dark:text-zinc-400 font-medium">
                {u.last_login ? formatDate(u.last_login, "dd/MM/yyyy HH:mm") : "Nunca"}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const RankingPage = () => {
  const { users } = useData();
  const loading = false; // Data is now managed by DataProvider

  if (loading) return (
    <div className="flex items-center justify-center py-20">
      <motion.div 
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
        className="w-10 h-10 border-4 border-emerald-600 border-t-transparent rounded-full"
      />
    </div>
  );

  return (
    <div className="space-y-8">
      <div className="text-center space-y-2">
        <h2 className="text-3xl font-black text-gray-900 dark:text-white flex items-center justify-center gap-3">
          <Trophy className="w-8 h-8 text-yellow-500" />
          Ranking da Turma
        </h2>
        <p className="text-gray-500 dark:text-zinc-400">Os alunos mais engajados da sala.</p>
      </div>

      <div className="grid grid-cols-3 gap-4 items-end max-w-2xl mx-auto pt-8">
        {/* 2nd Place */}
        {users[1] && (
          <div className="flex flex-col items-center">
            <div className="text-2xl mb-2">🥈</div>
            <div className="bg-white dark:bg-zinc-900 p-4 rounded-t-3xl border-x border-t border-gray-100 dark:border-zinc-800 shadow-sm w-full text-center h-24 flex flex-col justify-center transition-colors duration-300">
              <p className="font-bold text-sm truncate dark:text-zinc-100">{users[1].name.split(' ')[0]}</p>
              <p className="text-emerald-600 dark:text-emerald-400 font-black">{users[1].points}</p>
            </div>
          </div>
        )}
        {/* 1st Place */}
        {users[0] && (
          <div className="flex flex-col items-center scale-110 z-10">
            <div className="text-4xl mb-2">🥇</div>
            <div className="bg-white dark:bg-zinc-900 p-6 rounded-t-3xl border-x border-t-4 border-t-yellow-400 border-gray-100 dark:border-zinc-800 shadow-xl w-full text-center h-32 flex flex-col justify-center transition-colors duration-300">
              <p className="font-bold text-lg truncate dark:text-zinc-100">{users[0].name.split(' ')[0]}</p>
              <p className="text-emerald-600 dark:text-emerald-400 text-2xl font-black">{users[0].points}</p>
            </div>
          </div>
        )}
        {/* 3rd Place */}
        {users[2] && (
          <div className="flex flex-col items-center">
            <div className="text-2xl mb-2">🥉</div>
            <div className="bg-white dark:bg-zinc-900 p-4 rounded-t-3xl border-x border-t border-gray-100 dark:border-zinc-800 shadow-sm w-full text-center h-20 flex flex-col justify-center transition-colors duration-300">
              <p className="font-bold text-sm truncate dark:text-zinc-100">{users[2].name.split(' ')[0]}</p>
              <p className="text-emerald-600 dark:text-emerald-400 font-black">{users[2].points}</p>
            </div>
          </div>
        )}
      </div>

      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-sm overflow-hidden transition-colors duration-300">
        {users.map((u, i) => (
          <div key={u.id} className={`flex items-center p-4 gap-4 ${i !== users.length - 1 ? 'border-b border-gray-50 dark:border-zinc-800' : ''} ${i < 3 ? 'bg-emerald-50/30 dark:bg-emerald-900/10' : ''}`}>
            <span className="w-8 text-center font-black text-gray-400 dark:text-zinc-600">{i + 1}</span>
            <div className="flex-1">
              <p className="font-bold text-gray-900 dark:text-zinc-100">{u.name}</p>
              <p className="text-xs text-gray-400 dark:text-zinc-500">{u.email}</p>
            </div>
            <div className="text-right">
              <p className="font-black text-emerald-600 dark:text-emerald-400">{u.points} pts</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const AdminPanel = () => {
  const { user } = useAuth();
  const { users } = useData();

  const adjustPoints = async (id: string, amount: number) => {
    await fetch(`/api/users/${id}/adjust-points`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": user!.id },
      body: JSON.stringify({ amount }),
    });
  };

  const handleExport = async () => {
    try {
      const res = await fetch("/api/admin/export", {
        headers: { "x-user-id": user!.id }
      });
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mural_backup_${new Date().toISOString().split('T')[0]}.json`;
      a.click();
    } catch (e) {
      alert("Erro ao exportar backup");
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string);
        // Suporta tanto o formato exportado { version, data: {...} } quanto o formato direto {...}
        const importData = parsed.data || parsed;
        
        const res = await fetch("/api/admin/import", {
          method: "POST",
          headers: { 
            "Content-Type": "application/json",
            "x-user-id": user!.id 
          },
          body: JSON.stringify({ data: importData })
        });
        if (res.ok) {
          alert("Backup restaurado com sucesso! A página será recarregada.");
          window.location.reload();
        } else {
          const err = await res.json();
          alert(`Erro ao restaurar backup: ${err.error || 'Erro desconhecido'}`);
        }
      } catch (e) {
        alert("Erro ao processar arquivo de backup. Verifique se o arquivo está correto.");
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold flex items-center gap-3 text-gray-900 dark:text-white">
          <ShieldCheck className="w-7 h-7 text-emerald-500" />
          Painel do Líder
        </h2>
        <div className="flex gap-2">
          <button 
            onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl text-xs font-bold text-gray-600 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-all"
          >
            <Download className="w-4 h-4" />
            Exportar Backup
          </button>
          <label className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-xl text-xs font-bold text-gray-600 dark:text-zinc-400 hover:bg-gray-50 dark:hover:bg-zinc-800 cursor-pointer transition-all">
            <Upload className="w-4 h-4" />
            Importar Backup
            <input type="file" className="hidden" accept=".json" onChange={handleImport} />
          </label>
        </div>
      </div>

      <div className="bg-emerald-50 dark:bg-emerald-900/20 p-4 rounded-2xl border border-emerald-100 dark:border-emerald-900/30 flex gap-4 items-start">
        <div className="p-2 bg-white dark:bg-zinc-900 rounded-xl shadow-sm">
          <Database className="w-5 h-5 text-emerald-600" />
        </div>
        <div>
          <h4 className="font-bold text-emerald-900 dark:text-emerald-100 text-sm">Persistência de Dados Ativada</h4>
          <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-1">
            Seus dados agora estão protegidos por um sistema de inicialização segura. 
            Como precaução extra, use os botões acima para baixar uma cópia dos seus dados semanalmente.
            Nota: Após importar um backup, peça para que outros alunos recarreguem a página para ver as atualizações.
          </p>
        </div>
      </div>

      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-sm overflow-hidden transition-colors duration-300">
        <div className="p-4 border-b border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-800/50 text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase tracking-widest flex justify-between">
          <span>Gerenciar Alunos</span>
          <span>Status de Acesso</span>
        </div>
        {users.map(u => (
          <div key={u.id} className="flex items-center p-4 gap-4 border-b border-gray-50 dark:border-zinc-800 last:border-0">
            <div className="flex-1">
              <div className="flex items-center gap-2">
                <p className="font-bold text-gray-900 dark:text-zinc-100">{u.name}</p>
                {u.isOnline ? (
                  <span className="flex items-center gap-1">
                    <span className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse"></span>
                    <span className="text-[9px] font-bold text-emerald-600 uppercase">Online</span>
                  </span>
                ) : u.last_login ? (
                  <span className="w-2 h-2 bg-gray-300 dark:bg-zinc-700 rounded-full" title="Offline"></span>
                ) : (
                  <span className="w-2 h-2 bg-gray-200 dark:bg-zinc-800 rounded-full border border-gray-300" title="Nunca acessou"></span>
                )}
              </div>
              <p className="text-[10px] text-gray-400 dark:text-zinc-500 uppercase font-bold">
                {u.last_login 
                  ? `Último acesso: ${formatDate(u.last_login, "dd/MM HH:mm")}`
                  : "Nunca acessou"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-black text-emerald-600 dark:text-emerald-400 mr-4">{u.points} pts</span>
              <button 
                onClick={() => adjustPoints(u.id, -1)}
                className="w-8 h-8 rounded-lg bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-900/40 transition-all"
              >
                -1
              </button>
              <button 
                onClick={() => adjustPoints(u.id, 1)}
                className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 text-emerald-500 dark:text-emerald-400 flex items-center justify-center hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-all"
              >
                +1
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const ActivityAdmin = () => {
  const { user } = useAuth();
  const { id } = useParams();
  const [activity, setActivity] = useState<Activity | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [completions, setCompletions] = useState<string[]>([]);

  const fetchData = async () => {
    try {
      const [actRes, userRes, compRes] = await Promise.all([
        fetch("/api/activities"),
        fetch("/api/users"),
        fetch(`/api/activities/${id}/completions`, { headers: { "x-user-id": user!.id } })
      ]);
      
      if (actRes.ok && userRes.ok && compRes.ok) {
        const acts = await actRes.json();
        const found = acts.find((a: any) => a.id === Number(id));
        if (found) {
          setActivity(found);
          setUsers(await userRes.json());
          setCompletions(await compRes.json());
        }
      }
    } catch (error) {
      console.error("Error fetching activity data:", error);
    }
  };

  useEffect(() => { fetchData(); }, [id]);

  const toggleCompletion = async (userId: string) => {
    await fetch(`/api/activities/${id}/toggle-completion`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": user!.id },
      body: JSON.stringify({ userId, points: activity?.points }),
    });
    fetchData();
  };

  if (!activity) return null;

  return (
    <div className="space-y-6">
      <Link to="/atividades" className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-2">
        <ChevronRight className="w-4 h-4 rotate-180" />
        Voltar para Atividades
      </Link>
      
      <div className="bg-white dark:bg-zinc-900 p-6 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-sm transition-colors duration-300">
        <div className="flex items-center gap-3 mb-2">
          <h2 className="text-2xl font-bold dark:text-zinc-100">{activity.title}</h2>
          {activity.subject && (
            <span className="bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider">
              {activity.subject}
            </span>
          )}
        </div>
        <p className="text-gray-500 dark:text-zinc-400">{activity.description}</p>
        <div className="mt-4 flex gap-4">
          <span className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 px-3 py-1 rounded-full text-xs font-black">
            VALE {activity.points} PONTOS
          </span>
        </div>
      </div>

      <div className="bg-white dark:bg-zinc-900 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-sm overflow-hidden transition-colors duration-300">
        <div className="p-4 border-b border-gray-100 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-800/50 text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase tracking-widest">
          Atribuir Pontos aos Alunos
        </div>
        {users.map(u => {
          const isDone = completions.includes(u.id);
          return (
            <div key={u.id} className="flex items-center p-4 gap-4 border-b border-gray-50 dark:border-zinc-800 last:border-0">
              <div className="flex-1">
                <p className="font-bold text-gray-900 dark:text-zinc-100">{u.name}</p>
                <p className="text-xs text-gray-400 dark:text-zinc-500">{u.email}</p>
              </div>
              <button 
                onClick={() => toggleCompletion(u.id)}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl font-bold text-sm transition-all ${
                  isDone 
                    ? "bg-emerald-600 text-white" 
                    : "bg-gray-100 dark:bg-zinc-800 text-gray-400 dark:text-zinc-500 hover:bg-gray-200 dark:hover:bg-zinc-700"
                }`}
              >
                {isDone ? <CheckCircle className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {isDone ? "Concluído" : "Marcar Concluído"}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const AnnouncementDetailsPage = () => {
  const { user } = useAuth();
  const { id } = useParams();
  const { announcements } = useData();
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const [isRead, setIsRead] = useState(false);
  const [aiSummary, setAiSummary] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  useEffect(() => {
    const found = announcements.find(a => a.id === Number(id));
    if (found) setAnnouncement(found);
  }, [id, announcements]);

  const fetchViews = async () => {
    if (!user) return;
    try {
      const viewsRes = await fetch("/api/announcements/views", { headers: { "x-user-id": user.id } });
      if (viewsRes.ok) {
        const views = await viewsRes.json();
        setIsRead(views.includes(Number(id)));
      }
    } catch (e) {}
  };

  useEffect(() => {
    fetchViews();
  }, [id, user]);

  const handleMarkAsRead = async () => {
    if (!announcement) return;
    await fetch(`/api/announcements/${announcement.id}/view`, {
      method: "POST",
      headers: { "x-user-id": user!.id }
    });
    fetchViews();
  };

  const handleAiSummary = async () => {
    if (!announcement || isAnalyzing) return;
    setIsAnalyzing(true);
    const summary = await analyzeContent(announcement.content, "Resuma este aviso escolar de forma concisa e direta, destacando os pontos mais importantes.");
    setAiSummary(summary);
    setIsAnalyzing(false);
  };

  if (!announcement) return (
    <div className="flex items-center justify-center py-20">
      <motion.div 
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
        className="w-10 h-10 border-4 border-emerald-600 border-t-transparent rounded-full"
      />
    </div>
  );

  return (
    <div className="space-y-6">
      <Link to="/avisos" className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-2">
        <ChevronRight className="w-4 h-4 rotate-180" />
        Voltar para Avisos
      </Link>
      
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className={`bg-white dark:bg-zinc-900 p-8 rounded-3xl border shadow-sm transition-colors duration-300 ${announcement.is_important ? 'border-red-100 dark:border-red-900/30' : 'border-gray-100 dark:border-zinc-800'}`}
      >
        <div className="flex flex-col md:flex-row justify-between items-start gap-4 mb-6">
          <div>
            {announcement.is_important && (
              <div className="flex items-center gap-2 text-red-500 font-bold text-xs uppercase tracking-widest mb-2">
                <AlertTriangle className="w-4 h-4" />
                Aviso Importante
              </div>
            )}
            <div className="flex items-center gap-3 mb-2">
              <h2 className={`text-3xl font-bold ${announcement.is_important ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-zinc-100'}`}>{announcement.title}</h2>
              {!isRead && user?.role !== "leader" && <span className="w-3 h-3 bg-emerald-500 rounded-full animate-pulse"></span>}
            </div>
            <span className="text-xs text-gray-400 dark:text-zinc-500 font-bold uppercase tracking-widest block">
              Publicado em {formatDate(announcement.date, "PPPP", { locale: ptBR })}
            </span>
          </div>
          
          <div className="flex gap-2 w-full md:w-auto">
            <button 
              onClick={handleAiSummary}
              disabled={isAnalyzing}
              className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-2xl text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-all disabled:opacity-50"
            >
              <Sparkles className={`w-4 h-4 ${isAnalyzing ? "animate-pulse" : ""}`} />
              {isAnalyzing ? "Analisando..." : "Resumir com IA"}
            </button>

            {user?.role !== "leader" && !isRead && (
              <button 
                onClick={handleMarkAsRead}
                className="flex-1 md:flex-none px-6 py-3 bg-emerald-600 text-white rounded-2xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200 dark:shadow-none"
              >
                Marcar como Lido
              </button>
            )}
          </div>
        </div>

        <AnimatePresence>
          {aiSummary && (
            <motion.div 
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-8 p-4 bg-emerald-50/50 dark:bg-emerald-900/10 border border-emerald-100 dark:border-emerald-900/30 rounded-2xl"
            >
              <div className="flex items-center gap-2 mb-2 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold uppercase tracking-widest">
                <Sparkles className="w-3 h-3" />
                Resumo da Inteligência Artificial
              </div>
              <p className="text-sm text-emerald-800 dark:text-emerald-200 leading-relaxed italic">
                "{aiSummary}"
              </p>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="space-y-4">
          <p className="text-gray-600 dark:text-zinc-400 whitespace-pre-wrap leading-relaxed text-lg">
            {announcement.content}
          </p>
        </div>
      </motion.div>
    </div>
  );
};

const ActivityDetailsPage = () => {
  const { user } = useAuth();
  const { id } = useParams();
  const { activities } = useData();
  const [activity, setActivity] = useState<Activity | null>(null);
  const [isDone, setIsDone] = useState(false);
  const [aiTips, setAiTips] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);

  useEffect(() => {
    const found = activities.find(a => a.id === Number(id));
    if (found) setActivity(found);
  }, [id, activities]);

  const fetchStatus = async () => {
    if (!user) return;
    try {
      const statusRes = await fetch("/api/activities/status", { headers: { "x-user-id": user.id } });
      if (statusRes.ok) {
        const status = await statusRes.json();
        setIsDone(status.includes(Number(id)));
      }
    } catch (e) {}
  };

  useEffect(() => {
    fetchStatus();
  }, [id, user, activities]);

  const handleToggleStatus = async () => {
    if (!activity) return;
    await fetch(`/api/activities/${activity.id}/toggle-status`, {
      method: "POST",
      headers: { "x-user-id": user!.id }
    });
    fetchStatus();
  };

  const handleAiTips = async () => {
    if (!activity || isAnalyzing) return;
    setIsAnalyzing(true);
    const tips = await analyzeContent(
      `Atividade: ${activity.title}\nDescrição: ${activity.description}\nMateria: ${activity.subject || 'Geral'}`, 
      "Com base nesta atividade escolar, forneça 3 dicas práticas de estudo ou passos para realizá-la com sucesso. Seja motivador."
    );
    setAiTips(tips);
    setIsAnalyzing(false);
  };

  if (!activity) return (
    <div className="flex items-center justify-center py-20">
      <motion.div 
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
        className="w-10 h-10 border-4 border-emerald-600 border-t-transparent rounded-full"
      />
    </div>
  );

  return (
    <div className="space-y-6">
      <Link to="/atividades" className="text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-2">
        <ChevronRight className="w-4 h-4 rotate-180" />
        Voltar para Atividades
      </Link>
      
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-white dark:bg-zinc-900 p-8 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-sm transition-colors duration-300"
      >
        <div className="flex flex-col md:flex-row justify-between items-start gap-4 mb-6">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h2 className="text-3xl font-bold text-gray-900 dark:text-zinc-100">{activity.title}</h2>
              {isDone && (
                <div className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 px-3 py-1 rounded-full text-xs font-black uppercase tracking-widest">
                  <CheckCircle className="w-4 h-4" />
                  Concluída
                </div>
              )}
            </div>
            {activity.subject && (
              <p className="text-emerald-600 dark:text-emerald-400 font-bold text-sm uppercase tracking-widest mb-3">
                {activity.subject}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <span className="bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 px-3 py-1 rounded-full text-xs font-black uppercase">
                +{activity.points} PONTOS
              </span>
              <span className="bg-red-50 dark:bg-red-900/20 text-red-500 dark:text-red-400 px-3 py-1 rounded-full text-xs font-bold uppercase flex items-center gap-1">
                <XCircle className="w-3 h-3" />
                Prazo: {formatDate(activity.deadline, "dd/MM/yyyy")}
              </span>
              {activity.pdf_data && (
                <a 
                  href={activity.pdf_data} 
                  download={`${activity.title}.pdf`}
                  className="bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 px-3 py-1 rounded-full text-xs font-bold uppercase flex items-center gap-1 hover:bg-blue-100 transition-all"
                >
                  <FileText className="w-3 h-3" />
                  Ver PDF Anexo
                </a>
              )}
            </div>
          </div>
          
          <div className="flex gap-2 w-full md:w-auto">
            <button 
              onClick={handleAiTips}
              disabled={isAnalyzing}
              className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-3 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 rounded-2xl text-xs font-bold hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-all disabled:opacity-50"
            >
              <Bot className={`w-4 h-4 ${isAnalyzing ? "animate-pulse" : ""}`} />
              {isAnalyzing ? "Pensando..." : "Dicas de Estudo IA"}
            </button>

            {user?.role !== "leader" && (
              <button 
                onClick={handleToggleStatus}
                className={`flex-1 md:flex-none px-6 py-3 rounded-2xl font-bold transition-all shadow-lg ${
                  isDone 
                    ? "bg-gray-100 dark:bg-zinc-800 text-gray-400 dark:text-zinc-500 shadow-none" 
                    : "bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-200 dark:shadow-none"
                }`}
              >
                {isDone ? "Atividade Concluída" : "Marcar como Concluída"}
              </button>
            )}
          </div>
        </div>

        <AnimatePresence>
          {aiTips && (
            <motion.div 
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-8 p-6 bg-emerald-50/50 dark:bg-emerald-900/10 border border-emerald-100 dark:border-emerald-900/30 rounded-2xl"
            >
              <div className="flex items-center gap-2 mb-3 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold uppercase tracking-widest">
                <Bot className="w-3 h-3" />
                Sugestões do Assistente IA
              </div>
              <div className="text-sm text-emerald-800 dark:text-emerald-200 leading-relaxed prose prose-sm dark:prose-invert max-w-none">
                <ReactMarkdown>{aiTips}</ReactMarkdown>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="space-y-4">
          <h3 className="text-lg font-bold text-gray-800 dark:text-zinc-200 border-b border-gray-50 dark:border-zinc-800 pb-2">Descrição da Atividade</h3>
          <p className="text-gray-600 dark:text-zinc-400 whitespace-pre-wrap leading-relaxed">
            {activity.description || "Nenhuma descrição detalhada fornecida."}
          </p>
        </div>

        {user?.role === "leader" && (
          <div className="mt-8 pt-8 border-t border-gray-50 dark:border-zinc-800 flex gap-4">
            <Link 
              to={`/admin/atividade/${activity.id}`}
              className="bg-emerald-600 text-white px-6 py-3 rounded-2xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200 dark:shadow-none"
            >
              Gerenciar Pontuação dos Alunos
            </Link>
          </div>
        )}
      </motion.div>
    </div>
  );
};

const ProfilePage = () => {
  const { user } = useAuth();
  const LEADER_PHONE = "5533997326173"; // Número atualizado: (33) 997326173
  const whatsappUrl = `https://wa.me/${LEADER_PHONE}?text=Estou%20com%20uma%20dúvida.%20Pode%20me%20ajudar?`;

  return (
    <div className="max-w-md mx-auto space-y-8 pt-8">
      <div className="text-center space-y-4">
        <div className="w-32 h-32 bg-emerald-100 dark:bg-emerald-900/30 rounded-full flex items-center justify-center mx-auto border-4 border-white dark:border-zinc-800 shadow-lg transition-colors duration-300">
          <UserIcon className="w-16 h-16 text-emerald-600 dark:text-emerald-400" />
        </div>
        <div>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-zinc-100">{user?.name}</h2>
          <p className="text-gray-500 dark:text-zinc-400">{user?.email}</p>
          <div className="flex flex-col items-center gap-3 mt-4">
            <span className="inline-block bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 px-4 py-1 rounded-full text-xs font-bold uppercase tracking-widest">
              {user?.role === "leader" ? "Líder da Sala" : "Estudante"}
            </span>
            
            {user?.role !== "leader" && (
              <a 
                href={whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-2 px-6 py-3 bg-emerald-600 text-white rounded-2xl font-bold hover:bg-emerald-700 transition-all shadow-lg shadow-emerald-200 dark:shadow-none"
              >
                <MessageCircle className="w-5 h-5" />
                Falar com o Líder
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-zinc-900 p-8 rounded-3xl border border-gray-100 dark:border-zinc-800 shadow-sm text-center transition-colors duration-300">
        <p className="text-xs font-bold text-gray-400 dark:text-zinc-500 uppercase tracking-widest mb-2">Pontuação Acumulada</p>
        <p className="text-6xl font-black text-emerald-600 dark:text-emerald-400">{user?.points}</p>
        <div className="mt-6 pt-6 border-t border-gray-50 dark:border-zinc-800">
          <p className="text-sm text-gray-500 dark:text-zinc-400 italic">"O sucesso é a soma de pequenos esforços repetidos dia após dia."</p>
        </div>
      </div>
    </div>
  );
};

// --- Main App ---

export default function App() {
  return (
    <AuthProvider>
      <DataProvider>
        <Router>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/" element={
              <ProtectedRoute>
                <Layout><Dashboard /></Layout>
              </ProtectedRoute>
            } />
            <Route path="/avisos" element={
              <ProtectedRoute>
                <Layout><AnnouncementsPage /></Layout>
              </ProtectedRoute>
            } />
            <Route path="/avisos/:id" element={
              <ProtectedRoute>
                <Layout><AnnouncementDetailsPage /></Layout>
              </ProtectedRoute>
            } />
            <Route path="/atividades" element={
              <ProtectedRoute>
                <Layout><ActivitiesPage /></Layout>
              </ProtectedRoute>
            } />
            <Route path="/atividades/:id" element={
              <ProtectedRoute>
                <Layout><ActivityDetailsPage /></Layout>
              </ProtectedRoute>
            } />
            <Route path="/ranking" element={
              <ProtectedRoute>
                <Layout><RankingPage /></Layout>
              </ProtectedRoute>
            } />
            <Route path="/usuarios" element={
              <ProtectedRoute>
                <Layout><UsersPage /></Layout>
              </ProtectedRoute>
            } />
            <Route path="/perfil" element={
              <ProtectedRoute>
                <Layout><ProfilePage /></Layout>
              </ProtectedRoute>
            } />
            <Route path="/admin" element={
              <ProtectedRoute leaderOnly>
                <Layout><AdminPanel /></Layout>
              </ProtectedRoute>
            } />
            <Route path="/admin/atividade/:id" element={
              <ProtectedRoute leaderOnly>
                <Layout><ActivityAdmin /></Layout>
              </ProtectedRoute>
            } />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </Router>
      </DataProvider>
    </AuthProvider>
  );
}

const ProtectedRoute = ({ children, leaderOnly }: { children: React.ReactNode, leaderOnly?: boolean }) => {
  const { user, loading } = useAuth();
  
  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-zinc-950 transition-colors duration-300">
      <motion.div 
        animate={{ rotate: 360 }}
        transition={{ repeat: Infinity, duration: 1, ease: "linear" }}
        className="w-10 h-10 border-4 border-emerald-600 border-t-transparent rounded-full"
      />
    </div>
  );
  
  if (!user) return <Navigate to="/login" />;
  if (leaderOnly && user.role !== "leader") return <Navigate to="/" />;
  
  return <>{children}</>;
};
