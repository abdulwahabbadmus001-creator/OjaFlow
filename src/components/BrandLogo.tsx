export const CANONICAL_OJAFLOW_LOGO_SRC = '/ojaflow-of.svg?v=2';

type BrandLogoProps = {
  compact?: boolean;
  subtitle?: string;
};

export default function BrandLogo({
  compact = false,
  subtitle
}: BrandLogoProps) {
  const size = compact ? 39 : 46;
  return (
    <div className={compact ? 'of-brand compact' : 'of-brand'}>
      <span className="of-monogram" aria-hidden="true">
        <img
          src={CANONICAL_OJAFLOW_LOGO_SRC}
          alt=""
          width={size}
          height={size}
          className="of-logo-svg"
          decoding="async"
        />
      </span>

      <span className="of-brand-copy">
        <strong>OjaFlow</strong>
        {subtitle && <small>{subtitle}</small>}
      </span>
    </div>
  );
}