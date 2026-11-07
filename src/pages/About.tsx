import { ArrowRight, Target, Shield, Zap } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function About() {
  return (
    <div className="w-full">
      {/* Hero */}
      <section className="pt-32 pb-20 bg-bg-light text-center px-4">
        <h1 className="text-4xl md:text-6xl font-display font-bold text-primary mb-6">About ELHOUMA</h1>
        <p className="text-xl text-gray-600 max-w-2xl mx-auto leading-relaxed">
          More than a franchise. A community of operators dedicated to delivering excellence and sustainable growth.
        </p>
      </section>

      {/* Mission Vision Values */}
      <section className="py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-12">
             <div className="text-center p-8 rounded-3xl bg-gray-50 border border-gray-100">
               <Target size={40} className="text-accent mx-auto mb-6" />
               <h3 className="text-2xl font-bold text-primary mb-4">Our Mission</h3>
               <p className="text-gray-600 leading-relaxed">To help entrepreneurs grow through a highly structured and supportive franchise system, reducing risk and accelerating profitability.</p>
             </div>
             <div className="text-center p-8 rounded-3xl bg-gray-50 border border-gray-100">
               <Zap size={40} className="text-accent mx-auto mb-6" />
               <h3 className="text-2xl font-bold text-primary mb-4">Our Vision</h3>
               <p className="text-gray-600 leading-relaxed">To build the strongest, most resilient franchise network across regional communities and emerging markets.</p>
             </div>
             <div className="text-center p-8 rounded-3xl bg-gray-50 border border-gray-100">
               <Shield size={40} className="text-accent mx-auto mb-6" />
               <h3 className="text-2xl font-bold text-primary mb-4">Our Values</h3>
               <p className="text-gray-600 leading-relaxed">Trust, growth, dedicated support, uncompromising professionalism, operational consistency, and true partnership.</p>
             </div>
          </div>
        </div>
      </section>

      {/* Story */}
      <section className="py-24 bg-primary text-white">
        <div className="max-w-4xl mx-auto px-4 text-center">
          <h2 className="text-4xl font-display font-bold mb-8">The Story Behind The Network</h2>
          <p className="text-lg text-white/80 leading-relaxed mb-8">
            ELHOUMA Franchise Network started with a simple observation: independent entrepreneurs were struggling not because of lack of ambition, but due to a lack of structured operational systems. We built ELHOUMA to bridge that gap. Today, we empower carefully selected partners to operate thriving businesses leveraging our established supply chains, marketing engines, and rigorous training protocols.
          </p>
          <Link 
            to="/apply" 
            className="inline-flex items-center gap-2 px-8 py-4 bg-accent hover:bg-accent-hover text-white font-bold rounded-full transition-transform active:scale-95"
          >
            Become a Partner <ArrowRight size={20} />
          </Link>
        </div>
      </section>
    </div>
  );
}
