import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { cn } from '../lib/utils';
import { motion } from 'motion/react';

type FormData = {
  fullName: string;
  email: string;
  phone: string;
  cityCountry: string;
  preferredLocation: string;
  investmentBudget: string;
  businessExperience: string;
  startDate: string;
  message: string;
  consent: boolean;
};

export default function Apply() {
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { register, handleSubmit, formState: { errors } } = useForm<FormData>();

  const onSubmit = async (data: FormData) => {
    setIsSubmitting(true);
    // Simulate network request
    await new Promise(resolve => setTimeout(resolve, 1500));
    console.log("Form Submitted", data);
    
    // Save to local storage for Admin Dashboard Mock
    const existingLeads = JSON.parse(localStorage.getItem('elhouma_leads') || '[]');
    const newLead = {
      ...data,
      id: Date.now().toString(),
      status: 'New',
      submittedAt: new Date().toISOString()
    };
    localStorage.setItem('elhouma_leads', JSON.stringify([newLead, ...existingLeads]));

    setIsSubmitting(false);
    setIsSubmitted(true);
  };

  if (isSubmitted) {
    return (
      <div className="min-h-[80vh] flex items-center justify-center bg-bg-light p-4">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95 }}
          animate={{ opacity: 1, scale: 1 }}
          className="max-w-xl w-full bg-white p-10 rounded-3xl shadow-xl text-center"
        >
          <div className="w-20 h-20 bg-green-100 text-green-600 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle2 size={40} />
          </div>
          <h2 className="text-3xl font-display font-bold text-primary mb-4">Application Received</h2>
          <p className="text-gray-600 text-lg mb-8 leading-relaxed">
            Thank you for your interest in ELHOUMA FRANCHISE NETWORK. Our franchise team will review your application and contact you soon.
          </p>
          <button 
            onClick={() => window.location.href = "/"}
            className="px-8 py-3 rounded-full bg-primary text-white font-semibold hover:bg-primary-light transition-colors"
          >
            Return Home
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg-light py-20 px-4 sm:px-6 lg:px-8">
      <div className="max-w-3xl mx-auto">
        <div className="text-center mb-12">
          <h1 className="text-4xl md:text-5xl font-display font-bold text-primary mb-4">
            Franchise Application
          </h1>
          <p className="text-lg text-gray-600">
            Take the first step toward franchise ownership. Complete the details below and our team will evaluate your profile.
          </p>
        </div>

        <div className="bg-white rounded-3xl shadow-xl p-8 md:p-12">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-semibold text-primary mb-2">Full Name *</label>
                <input 
                  type="text" 
                  {...register("fullName", { required: "Full name is required" })}
                  className={cn("w-full px-4 py-3 rounded-xl border bg-gray-50 focus:bg-white focus:ring-2 focus:ring-accent focus:border-accent outline-none transition-all", errors.fullName ? "border-red-500" : "border-gray-200")}
                  placeholder="John Doe"
                />
                {errors.fullName && <p className="text-red-500 text-xs mt-1">{errors.fullName.message}</p>}
              </div>
              
              <div>
                <label className="block text-sm font-semibold text-primary mb-2">Email Address *</label>
                <input 
                  type="email" 
                  {...register("email", { 
                    required: "Email is required",
                    pattern: { value: /^\S+@\S+$/i, message: "Invalid email" }
                  })}
                  className={cn("w-full px-4 py-3 rounded-xl border bg-gray-50 focus:bg-white focus:ring-2 focus:ring-accent focus:border-accent outline-none transition-all", errors.email ? "border-red-500" : "border-gray-200")}
                  placeholder="john@example.com"
                />
                {errors.email && <p className="text-red-500 text-xs mt-1">{errors.email.message}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold text-primary mb-2">Phone Number *</label>
                <input 
                  type="tel" 
                  {...register("phone", { required: "Phone number is required" })}
                  className={cn("w-full px-4 py-3 rounded-xl border bg-gray-50 focus:bg-white focus:ring-2 focus:ring-accent focus:border-accent outline-none transition-all", errors.phone ? "border-red-500" : "border-gray-200")}
                  placeholder="+1 (555) 000-0000"
                />
                {errors.phone && <p className="text-red-500 text-xs mt-1">{errors.phone.message}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold text-primary mb-2">City / Country *</label>
                <input 
                  type="text" 
                  {...register("cityCountry", { required: "Location is required" })}
                  className={cn("w-full px-4 py-3 rounded-xl border bg-gray-50 focus:bg-white focus:ring-2 focus:ring-accent focus:border-accent outline-none transition-all", errors.cityCountry ? "border-red-500" : "border-gray-200")}
                  placeholder="London, UK"
                />
                {errors.cityCountry && <p className="text-red-500 text-xs mt-1">{errors.cityCountry.message}</p>}
              </div>
              
              <div className="md:col-span-2">
                <label className="block text-sm font-semibold text-primary mb-2">Preferred Franchise Location</label>
                <input 
                  type="text" 
                  {...register("preferredLocation")}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-accent focus:border-accent outline-none transition-all"
                  placeholder="Specific city, area, or mall..."
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-primary mb-2">Investment Budget Range *</label>
                <select 
                  {...register("investmentBudget", { required: "Budget range is required" })}
                  className={cn("w-full px-4 py-3 rounded-xl border bg-gray-50 focus:bg-white focus:ring-2 focus:ring-accent focus:border-accent outline-none transition-all", errors.investmentBudget ? "border-red-500" : "border-gray-200")}
                >
                  <option value="">Select a range...</option>
                  <option value="$50,000 - $100,000">$50,000 - $100,000</option>
                  <option value="$100,000 - $250,000">$100,000 - $250,000</option>
                  <option value="$250,000 - $500,000">$250,000 - $500,000</option>
                  <option value="$500,000+">$500,000+</option>
                </select>
                {errors.investmentBudget && <p className="text-red-500 text-xs mt-1">{errors.investmentBudget.message}</p>}
              </div>

              <div>
                <label className="block text-sm font-semibold text-primary mb-2">When do you want to start? *</label>
                <select 
                  {...register("startDate", { required: "Start date is required" })}
                  className={cn("w-full px-4 py-3 rounded-xl border bg-gray-50 focus:bg-white focus:ring-2 focus:ring-accent focus:border-accent outline-none transition-all", errors.startDate ? "border-red-500" : "border-gray-200")}
                >
                  <option value="">Select timing...</option>
                  <option value="Immediately">Immediately</option>
                  <option value="Within 3 Months">Within 3 Months</option>
                  <option value="3-6 Months">3-6 Months</option>
                  <option value="6+ Months">6+ Months</option>
                </select>
                {errors.startDate && <p className="text-red-500 text-xs mt-1">{errors.startDate.message}</p>}
              </div>

              <div className="md:col-span-2">
                <label className="block text-sm font-semibold text-primary mb-2">Business Experience *</label>
                <textarea 
                  {...register("businessExperience", { required: "Experience details required" })}
                  rows={3}
                  className={cn("w-full px-4 py-3 rounded-xl border bg-gray-50 focus:bg-white focus:ring-2 focus:ring-accent focus:border-accent outline-none transition-all", errors.businessExperience ? "border-red-500" : "border-gray-200")}
                  placeholder="Briefly describe your business or management experience..."
                />
                {errors.businessExperience && <p className="text-red-500 text-xs mt-1">{errors.businessExperience.message}</p>}
              </div>

               <div className="md:col-span-2">
                <label className="block text-sm font-semibold text-primary mb-2">Additional Message</label>
                <textarea 
                  {...register("message")}
                  rows={3}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-accent focus:border-accent outline-none transition-all"
                  placeholder="Any questions or specific details you'd like to share?"
                />
              </div>

              <div className="md:col-span-2">
                <label className="flex items-start gap-3 cursor-pointer">
                  <input 
                    type="checkbox" 
                    {...register("consent", { required: "You must agree to proceed" })}
                    className="mt-1 w-5 h-5 rounded border-gray-300 text-accent focus:ring-accent focus:ring-offset-0"
                  />
                  <span className="text-sm text-gray-600">
                    I consent to ELHOUMA Franchise Network storing and processing my information to contact me regarding franchise opportunities in accordance with their privacy policy.
                  </span>
                </label>
                {errors.consent && <p className="text-red-500 text-xs mt-1">{errors.consent.message}</p>}
              </div>
            </div>

            <div className="pt-6 border-t border-gray-100">
              <button 
                type="submit" 
                disabled={isSubmitting}
                className="w-full py-5 rounded-xl font-bold transition-all active:scale-95 flex items-center justify-center gap-2 bg-primary hover:bg-primary-light text-white text-lg disabled:opacity-70"
              >
                {isSubmitting ? "Submitting Application..." : "Submit Application"}
                {!isSubmitting && <ArrowRight size={20} />}
              </button>
              <p className="text-center text-xs text-gray-400 mt-4">
                Your information is highly confidential.
              </p>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
