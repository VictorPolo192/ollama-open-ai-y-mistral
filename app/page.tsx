import { Channels } from "@/components/channels"

export default function Page() {
  return (
    <main className="neu-surface flex h-screen w-screen items-center justify-center overflow-hidden p-6">
      <section className="neu-raised flex h-[85vh] w-full max-w-3xl flex-col rounded-[2rem] p-6">
        <Channels />
      </section>
    </main>
  )
}
