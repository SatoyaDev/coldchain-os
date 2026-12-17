import { Link } from 'react-router-dom'

function LoginPage() {
  return (
    <div className="min-h-screen bg-white md:bg-slate-100 md:flex md:items-center md:justify-center md:p-6">
      <div className="min-h-screen md:min-h-0 w-full md:max-w-md bg-white flex flex-col md:rounded-3xl md:shadow-xl md:border md:border-slate-200 md:overflow-hidden">
        {/* Header Deep Navy */}
        <header className="bg-[#0F172A] text-white px-7 pt-12 pb-24 md:pb-16 rounded-b-3xl">
          <h1 className="text-3xl font-bold tracking-tight">ColdChain OS</h1>
          <p className="mt-2 text-sm text-slate-300">
            Orkestrator Rantai Dingin Pangan Lokal
          </p>
        </header>

        {/* Area Kartu Pilih Peran */}
        <main className="flex-1 flex items-center justify-center px-6 py-10">
          <section className="w-full rounded-2xl bg-slate-50 border border-slate-200 p-6 shadow-sm">
            <h2 className="text-2xl font-bold text-[#0F172A]">Masuk sebagai</h2>
            <p className="mt-1 text-sm text-slate-600">
              Pilih peran untuk melihat dasbor
            </p>

            <div className="mt-7 flex flex-col gap-3.5">
              <Link
                to="/hub"
                className="w-full rounded-xl bg-[#10B981] hover:bg-[#059669] active:bg-[#047857] text-white font-semibold py-3.5 px-4 text-center transition-colors shadow-sm"
              >
                Masuk sebagai Pengelola
              </Link>

              <Link
                to="/katalog"
                className="w-full rounded-xl bg-white hover:bg-slate-100 active:bg-slate-200 text-[#0F172A] font-semibold py-3.5 px-4 text-center border-2 border-[#0F172A] transition-colors"
              >
                Masuk sebagai Pembeli
              </Link>
            </div>
          </section>
        </main>
      </div>
    </div>
  )
}

export default LoginPage
