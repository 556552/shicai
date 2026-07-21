/** Keeps the compact product wordmark independent from low-frequency dialogs. */
export function BrandTitle() {
  return (
    <h1 className="brand-title">
      <img className="brand-title-mark" src={`${import.meta.env.BASE_URL}brand-mark.svg`} alt="" aria-hidden="true" />
      <span><strong>蓍蔡</strong><small>shī cài</small></span>
    </h1>
  )
}
