import { Search } from 'lucide-react'
import { forwardRef, type InputHTMLAttributes } from 'react'
import { NativeTextField } from './NativeTextField'
import { nativeClassNames } from './nativeClassNames'

export type NativeSearchFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & {
  fieldClassName?: string
}

export const NativeSearchField = forwardRef<HTMLInputElement, NativeSearchFieldProps>(function NativeSearchField({
  className,
  fieldClassName,
  ...props
}, ref) {
  return (
    <NativeTextField
      className={nativeClassNames('native-search-input', className)}
      fieldClassName={nativeClassNames('native-search-field', fieldClassName)}
      leadingIcon={<Search size={16} />}
      ref={ref}
      type="search"
      {...props}
    />
  )
})
