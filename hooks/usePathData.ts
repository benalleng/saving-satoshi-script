import { usePathname } from 'next/navigation'

export default function usePathData() {
  const pathName = usePathname() || ''

  const [
    lang = 'en',
    pageId = 'chapters',
    chapterId = 'chapter-1',
    lessonId = 'intro-1',
  ] = pathName.split('/').filter((p) => p)

  return {
    lang,
    pageId,
    chapterId,
    lessonId,
  }
}
