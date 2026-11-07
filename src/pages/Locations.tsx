import { MapPin, Search } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Locations() {
  const regions = [
    { name: "North America", available: true, count: "25+ Locations" },
    { name: "Europe", available: true, count: "10+ Locations" },
    { name: "Middle East", available: true, count: "15+ Locations" },
    { name: "Asia Pacific", available: false, count: "Expanding Soon" },
  ];

  return (
    <div className="w-full">
      <section className="pt-32 pb-20 bg-bg-light text-center px-4 border-b border-gray-100">
        <h1 className="text-4xl md:text-6xl font-display font-bold text-primary mb-6">Available Territories</h1>
        <p className="text-xl text-gray-600 max-w-2xl mx-auto leading-relaxed">
           Explore open markets and secure your exclusive franchise territory before it's gone.
        </p>
      </section>

      <section className="py-24 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
           
           {/* Interactive map placeholder */}
           <div className="w-full h-[500px] bg-gray-100 rounded-3xl mb-16 relative overflow-hidden border border-gray-200">
             {/* We use a stylized map image here as a placeholder for an actual embed */}
             <img src="https://images.unsplash.com/photo-1524661135-423995f22d0b?q=80&w=2674&auto=format&fit=crop" className="w-full h-full object-cover opacity-60 mix-blend-multiply" alt="World Map" />
             <div className="absolute inset-0 bg-primary/10" />
             
             {/* Map Pins */}
             <div className="absolute top-[30%] left-[20%] text-accent animate-bounce"><MapPin size={32} fill="currentColor" /></div>
             <div className="absolute top-[40%] left-[50%] text-accent animate-bounce" style={{animationDelay: "0.2s"}}><MapPin size={32} fill="currentColor" /></div>
             <div className="absolute top-[45%] left-[60%] text-accent animate-bounce" style={{animationDelay: "0.4s"}}><MapPin size={32} fill="currentColor" /></div>

             <div className="absolute top-6 left-6 right-6 md:right-auto md:w-96 bg-white p-6 rounded-2xl shadow-2xl">
               <h3 className="font-bold text-primary mb-2 text-lg">Check Territory Availability</h3>
               <p className="text-sm text-gray-500 mb-4">Enter your preferred city or zip code to see if a franchise territory is available.</p>
               <div className="flex gap-2">
                 <input type="text" placeholder="e.g. London" className="flex-1 border bg-gray-50 rounded-lg px-4 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
                 <button className="bg-primary text-white p-2 text-sm px-4 rounded-lg hover:bg-primary-light">Check</button>
               </div>
             </div>
           </div>

           {/* Regions Grid */}
           <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              {regions.map((region, i) => (
                <div key={i} className="p-6 rounded-2xl border border-gray-100 bg-white shadow-sm flex items-center justify-between">
                  <div>
                    <h4 className="font-bold text-primary mb-1">{region.name}</h4>
                    <p className="text-sm text-gray-500">{region.count}</p>
                  </div>
                  <div>
                    {region.available ? (
                      <span className="px-3 py-1 bg-green-50 text-green-700 text-xs font-bold rounded-full uppercase tracking-wider">Open</span>
                    ) : (
                      <span className="px-3 py-1 bg-gray-100 text-gray-600 text-xs font-bold rounded-full uppercase tracking-wider">Future</span>
                    )}
                  </div>
                </div>
              ))}
           </div>

           <div className="mt-16 text-center">
             <Link to="/apply" className="inline-flex items-center gap-2 font-bold text-primary hover:text-accent transition-colors bottom-border border-b-2 border-primary pb-1">
                 Don't see your region? Request a territory <ArrowRight size={20} className="inline ml-1" />
             </Link>
           </div>
        </div>
      </section>
    </div>
  );
}
import { ArrowRight } from 'lucide-react'; // Added import at bottom to avoid breaking replacement if it already had it, or use existing
