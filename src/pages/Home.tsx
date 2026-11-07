import { ArrowRight, CheckCircle2, TrendingUp, Users, Building, ShieldCheck, MapPin, ChevronRight, PlayCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';

export default function Home() {
  return (
    <div className="flex flex-col w-full">
      {/* 1. Hero Section */}
      <section className="relative pt-24 pb-32 lg:pt-36 lg:pb-40 overflow-hidden bg-primary text-white">
        <div className="absolute inset-0 z-0">
           <img 
            src="https://images.unsplash.com/photo-1556761175-5973b0f65e2c?q=80&w=2674&auto=format&fit=crop" 
            alt="Business environment" 
            className="w-full h-full object-cover opacity-20"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-primary via-primary/95 to-transparent" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
          <motion.div 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
          >
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 border border-white/20 text-sm font-medium mb-8">
              <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
              Now Expanding Nationwide
            </div>
            <h1 className="text-5xl lg:text-7xl font-bold tracking-tight mb-6 leading-[1.1] font-display text-white">
              Build Your<br /> Business With<br />
              <span className="text-accent">ELHOUMA</span>
            </h1>
            <p className="text-xl text-white/80 mb-10 max-w-xl leading-relaxed">
              Join a growing franchise network designed to help entrepreneurs launch, operate, and scale with confidence and proven support.
            </p>
            <div className="flex flex-col sm:flex-row gap-4">
              <Link 
                to="/apply" 
                className="px-8 py-4 rounded-full font-bold transition-transform active:scale-95 flex items-center justify-center gap-2 bg-accent hover:bg-accent-hover text-white text-lg shadow-xl shadow-accent/20"
              >
                Apply for a Franchise
                <ArrowRight size={20} />
              </Link>
              <Link 
                to="/opportunity" 
                className="px-8 py-4 rounded-full font-bold transition-transform active:scale-95 flex items-center justify-center gap-2 bg-white/10 hover:bg-white/20 text-white backdrop-blur-sm border border-white/20"
              >
                Request Information
              </Link>
            </div>
          </motion.div>
        </div>
      </section>

      {/* 2. Trust Indicators */}
      <section className="py-12 bg-white border-b border-gray-100">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 divide-x divide-gray-100">
            <div className="text-center px-4">
              <p className="text-4xl font-bold text-primary mb-2">50+</p>
              <p className="text-sm text-gray-500 font-medium uppercase tracking-wider">Active Branches</p>
            </div>
            <div className="text-center px-4">
              <p className="text-4xl font-bold text-primary mb-2">98%</p>
              <p className="text-sm text-gray-500 font-medium uppercase tracking-wider">Partner Success</p>
            </div>
            <div className="text-center px-4">
              <p className="text-4xl font-bold text-primary mb-2">15+</p>
              <p className="text-sm text-gray-500 font-medium uppercase tracking-wider">Cities Covered</p>
            </div>
            <div className="text-center px-4">
              <p className="text-4xl font-bold text-primary mb-2">24/7</p>
              <p className="text-sm text-gray-500 font-medium uppercase tracking-wider">Ops Support</p>
            </div>
          </div>
        </div>
      </section>

      {/* 3. The Opportunity */}
      <section className="py-24 bg-bg-light">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
             <div>
                <img 
                  src="https://images.unsplash.com/photo-1600880292203-757bb62b4baf?q=80&w=2670&auto=format&fit=crop" 
                  alt="Franchise Owner" 
                  className="rounded-3xl shadow-2xl object-cover h-[600px] w-full"
                />
             </div>
             <div>
               <h2 className="text-4xl font-display font-bold text-primary mb-6">
                 A Franchise Opportunity Built for Serious Entrepreneurs
               </h2>
               <p className="text-lg text-gray-600 mb-8 leading-relaxed">
                 The ELHOUMA Franchise Network provides a tested, scalable business framework. We remove the guesswork from starting your own business by offering a documented model that meets high market demand.
               </p>
               
               <ul className="space-y-6 mb-10">
                 {[
                   "Turnkey business model ready for execution",
                   "In-depth market analysis and location selection",
                   "Comprehensive staff training and onboarding",
                   "Continuous marketing and growth support"
                 ].map((item, i) => (
                   <li key={i} className="flex items-start gap-4">
                     <div className="mt-1 bg-accent/20 text-accent p-1 rounded-full">
                       <CheckCircle2 size={20} />
                     </div>
                     <span className="text-gray-700 font-medium">{item}</span>
                   </li>
                 ))}
               </ul>

               <Link to="/opportunity" className="inline-flex items-center gap-2 font-bold text-primary hover:text-accent transition-colors bottom-border border-b-2 border-primary pb-1">
                 Explore the Franchise Opportunity <ArrowRight size={20} />
               </Link>
             </div>
          </div>
        </div>
      </section>

      {/* 4. Why Choose ELHOUMA */}
      <section className="py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-16">
            <h2 className="text-4xl font-display font-bold text-primary mb-6">
              Why Partner With ELHOUMA
            </h2>
            <p className="text-gray-600 text-lg">
              We empower our franchise partners with unparalleled resources. Your success is our network's success.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {[
              { icon: ShieldCheck, title: "Proven Business Framework", desc: "A structured system designed to help franchise partners operate with clarity and efficiency." },
              { icon: Users, title: "Training & Onboarding", desc: "Guidance to help new franchisees understand operations, service, standards, and management." },
              { icon: TrendingUp, title: "Marketing Support", desc: "Brand materials, campaigns, and digital tools to help franchisees attract and retain customers." },
              { icon: Building, title: "Operational Guidance", desc: "Robust processes, systems, and dedicated support to help you manage daily business activities." },
              { icon: MapPin, title: "Growth-Focused Network", desc: "A progressive franchise model built to expand aggressively across multiple areas and communities." },
              { icon: PlayCircle, title: "Brand Recognition", desc: "A unified, strong brand identity that helps you operate confidently under one trusted network." }
            ].map((feature, i) => (
              <div key={i} className="p-8 rounded-3xl bg-bg-light border border-gray-100 hover:shadow-xl hover:shadow-primary/5 transition-all duration-300">
                <div className="w-14 h-14 bg-primary text-white rounded-2xl flex items-center justify-center mb-6">
                  <feature.icon size={28} />
                </div>
                <h3 className="text-xl font-bold text-primary mb-3">{feature.title}</h3>
                <p className="text-gray-600 leading-relaxed">
                  {feature.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. How It Works */}
      <section className="py-24 bg-primary text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
           <div className="text-center max-w-3xl mx-auto mb-20">
            <h2 className="text-4xl font-display font-bold text-white mb-6">
              4 Steps to Franchise Ownership
            </h2>
            <p className="text-white/70 text-lg">
              Our onboarding process is transparent and structured to set you up for absolute success.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 relative">
            <div className="hidden md:block absolute top-12 left-[12%] right-[12%] h-[1px] bg-white/20" />
            
            {[
              { num: "01", title: "Submit Application", desc: "Complete our simple franchise interest form to get started." },
              { num: "02", title: "Discovery Call", desc: "Our team reviews your goals and explains the detailed opportunity." },
              { num: "03", title: "Evaluation & Approval", desc: "We formally assess location, investment readiness, and partnership fit." },
              { num: "04", title: "Launch With Support", desc: "Receive comprehensive onboarding, training, and operational guidance." }
            ].map((step, i) => (
              <div key={i} className="relative z-10 flex flex-col items-center text-center">
                 <div className="w-24 h-24 rounded-full bg-primary border-8 border-white/5 flex items-center justify-center text-3xl font-display font-bold text-accent mb-6">
                   {step.num}
                 </div>
                 <h3 className="text-xl font-bold mb-3">{step.title}</h3>
                 <p className="text-white/60 text-sm leading-relaxed max-w-xs">{step.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-20 text-center">
             <Link 
                to="/apply" 
                className="inline-flex items-center justify-center px-8 py-4 rounded-full font-bold transition-transform active:scale-95 gap-2 bg-accent hover:bg-accent-hover text-white text-lg"
              >
                Start Your Application
             </Link>
          </div>
        </div>
      </section>

      {/* 6. Contact CTA / Final */}
      <section className="py-32 bg-white text-center">
        <div className="max-w-4xl mx-auto px-4">
          <h2 className="text-5xl font-display font-bold text-primary mb-8">
            Ready to Build Your Future With ELHOUMA FRANCHISE NETWORK?
          </h2>
          <p className="text-xl text-gray-600 mb-12">
            Take the first step toward becoming a franchise partner. Submit your interest today and our franchise evaluation team will contact you with the next steps.
          </p>
          <div className="flex justify-center">
             <Link 
                to="/apply" 
                className="px-10 py-5 rounded-full font-bold transition-transform active:scale-95 flex items-center justify-center gap-2 bg-primary hover:bg-primary-light text-white text-xl shadow-2xl"
              >
                Apply Now For Franchise
                <ArrowRight size={24} />
              </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
