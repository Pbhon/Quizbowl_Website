export function PageHeading({
  eyebrow,
  title,
  description,
}: {
  eyebrow?: string;
  title: string;
  description: string;
}) {
  return (
    <div className="space-y-2 border-b border-rule pb-5">
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1 className="text-4xl leading-tight font-extrabold tracking-tight sm:text-5xl">
        {title}
      </h1>
      <p className="max-w-2xl leading-7 text-muted-foreground">{description}</p>
    </div>
  );
}
