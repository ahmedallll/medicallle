import { Link, Outlet, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { Menu, X, ArrowRight, MessageCircle } from 'lucide-react';
import { cn } from '../../lib/utils';
import { motion, AnimatePresence } from 'motion/react';

export default function Layout() {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 10);
    };
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    setIsMobileMenuOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);

  const navLinks = [
    { name: 'About', path: '/about' },
    { name: 'Franchise Opportunity', path: '/opportunity' },
    { name: 'Process', path: '/process' },
    { name: 'Locations', path: '/locations' },
    { name: 'FAQ', path: '/faq' },
  ];

  return (
    <div className="min-h-screen flex flex-col font-sans">
      <header
        className={cn(
          "fixed top-0 inset-x-0 z-50 transition-all duration-300",
          isScrolled ? "bg-white/90 backdrop-blur-md shadow-sm py-4" : "bg-primary text-white py-6"
        )}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 group">
            <div className={cn(
               "w-10 h-10 rounded flex items-center justify-center font-bold text-xl transition-colors",
               isScrolled ? "bg-primary text-white" : "bg-white text-primary"
            )}>
              E
            </div>
            <div className="flex flex-col">
              <span className={cn("font-bold text-lg leading-none tracking-tight", isScrolled ? "text-primary" : "text-white")}>
                ELHOUMA
              </span>
              <span className={cn("text-[10px] tracking-[0.2em] font-medium opacity-80 uppercase leading-none mt-1", isScrolled ? "text-primary" : "text-white")}>
                Franchise Network
              </span>
            </div>
          </Link>

          {/* Desktop Nav */}
          <nav className="hidden lg:flex items-center gap-8">
            {navLinks.map((link) => (
              <Link
                key={link.path}
                to={link.path}
                className={cn(
                  "text-sm font-medium transition-colors hover:opacity-100",
                  isScrolled ? "text-gray-600 hover:text-primary" : "text-white/80 hover:text-white"
                )}
              >
                {link.name}
              </Link>
            ))}
            <Link
              to="/apply"
              className={cn(
                "px-5 py-2.5 rounded-full font-semibold text-sm transition-transform active:scale-95 flex items-center gap-2 shadow-md",
                "bg-accent hover:bg-accent-hover text-white"
              )}
            >
              Apply Now
              <ArrowRight size={16} />
            </Link>
          </nav>

          {/* Mobile Menu Toggle */}
          <button
            className="lg:hidden p-2"
            onClick={() => setIsMobileMenuOpen(true)}
          >
            <Menu size={24} className={isScrolled ? "text-primary" : "text-white"} />
          </button>
        </div>
      </header>

      {/* Mobile Menu */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-primary/40 backdrop-blur-sm z-50 lg:hidden"
              onClick={() => setIsMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: "spring", bounce: 0, duration: 0.4 }}
              className="fixed top-0 right-0 bottom-0 w-[85%] max-w-sm bg-white z-50 shadow-2xl p-6 flex flex-col lg:hidden"
            >
              <div className="flex justify-end border-b border-gray-100 pb-4 mb-6">
                <button onClick={() => setIsMobileMenuOpen(false)} className="p-2 bg-gray-100 rounded-full text-gray-500 hover:text-primary">
                  <X size={20} />
                </button>
              </div>
              <div className="flex flex-col gap-5">
                {navLinks.map((link) => (
                  <Link
                    key={link.path}
                    to={link.path}
                    className="text-lg font-medium text-gray-800 hover:text-accent transition-colors"
                  >
                    {link.name}
                  </Link>
                ))}
                <div className="mt-8 pt-8 border-t border-gray-100">
                  <Link
                    to="/apply"
                    className="w-full py-4 rounded-xl flex items-center justify-center gap-2 bg-accent text-white font-bold text-lg shadow-lg hover:bg-accent-hover transition-colors"
                  >
                    Apply for a Franchise
                  </Link>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <main className="flex-1 mt-[88px]">
        <Outlet />
      </main>

      <footer className="bg-primary text-white pt-20 pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-12 lg:gap-8 border-b border-white/10 pb-16">
            <div className="col-span-1 md:col-span-2 lg:col-span-1">
              <Link to="/" className="flex items-center gap-2 mb-6">
                 <div className="w-10 h-10 bg-white text-primary rounded flex items-center justify-center font-bold text-xl">
                  E
                </div>
                <div className="flex flex-col">
                  <span className="font-bold text-lg leading-none tracking-tight text-white">
                    ELHOUMA
                  </span>
                  <span className="text-[10px] tracking-[0.2em] font-medium opacity-80 uppercase leading-none mt-1 text-white">
                    Franchise Network
                  </span>
                </div>
              </Link>
              <p className="text-white/60 text-sm leading-relaxed mb-6">
                Building a growing franchise network designed to help entrepreneurs launch, operate, and scale with confidence.
              </p>
            </div>
            
            <div>
              <h4 className="font-bold mb-6 text-lg tracking-tight">Franchising</h4>
              <ul className="space-y-4">
                <li><Link to="/opportunity" className="text-white/60 hover:text-white text-sm transition-colors">The Opportunity</Link></li>
                <li><Link to="/process" className="text-white/60 hover:text-white text-sm transition-colors">How it Works</Link></li>
                <li><Link to="/about" className="text-white/60 hover:text-white text-sm transition-colors">Why Choose Us</Link></li>
              </ul>
            </div>

            <div>
              <h4 className="font-bold mb-6 text-lg tracking-tight">Resources</h4>
              <ul className="space-y-4">
                <li><Link to="/locations" className="text-white/60 hover:text-white text-sm transition-colors">Available Locations</Link></li>
                <li><Link to="/support" className="text-white/60 hover:text-white text-sm transition-colors">Support & Training</Link></li>
                <li><Link to="/faq" className="text-white/60 hover:text-white text-sm transition-colors">FAQ</Link></li>
              </ul>
            </div>

            <div>
              <h4 className="font-bold mb-6 text-lg tracking-tight">Contact</h4>
              <ul className="space-y-4 text-sm text-white/60">
                <li>contact@elhouma.com</li>
                <li>+1 (555) 123-4567</li>
                <li className="pt-4">
                  <Link to="/apply" className="text-accent hover:text-accent-hover font-semibold inline-flex items-center gap-1 transition-colors">
                    Start Your Application <ArrowRight size={14} />
                  </Link>
                </li>
              </ul>
            </div>
          </div>
          
          <div className="pt-8 flex flex-col md:flex-row justify-between items-center gap-4 text-xs text-white/40">
            <p>© {new Date().getFullYear()} ELHOUMA Franchise Network. All rights reserved.</p>
            <div className="flex gap-6">
              <Link to="/privacy" className="hover:text-white transition-colors">Privacy Policy</Link>
              <Link to="/terms" className="hover:text-white transition-colors">Terms of Service</Link>
              <Link to="/admin" className="hover:text-white transition-colors">Partner Login</Link>
            </div>
          </div>
        </div>
      </footer>

      {/* Floating WhatsApp Button */}
      <a 
        href="https://wa.me/15551234567" 
        target="_blank"
        rel="noopener noreferrer"
        className="fixed bottom-6 right-6 z-50 bg-[#25D366] text-white p-4 rounded-full shadow-2xl hover:scale-105 transition-transform flex items-center justify-center group"
        aria-label="Chat on WhatsApp"
      >
        <MessageCircle size={28} />
        <span className="absolute right-full mr-4 bg-white text-gray-800 text-sm font-semibold px-3 py-2 rounded-lg shadow-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none">
          Questions? Chat with us!
        </span>
      </a>
    </div>
  );
}
