export default function MaintenancePage() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-950 px-6 text-center text-white">
      <div className="max-w-xl">
        <div className="mb-6 text-5xl">🚗</div>

        <h1 className="mb-4 text-3xl font-bold sm:text-5xl">
          Kerala Car Trips
        </h1>

        <div className="mb-6 text-xl font-semibold text-amber-400">
          Temporarily Under Maintenance
        </div>

        <p className="mb-8 text-base leading-7 text-slate-300">
          We're making improvements and completing some final checks
          to provide you with a better travel experience.
          We'll be back soon!
        </p>

        <p className="text-sm text-slate-400">
          Thank you for your patience.
        </p>
      </div>
    </main>
  );
}
