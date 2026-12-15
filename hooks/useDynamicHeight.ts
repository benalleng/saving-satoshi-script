/* eslint-disable react-hooks/exhaustive-deps */
'use client'

import { DependencyList, useEffect } from 'react'

export default function useDynamicHeight(deps?: DependencyList) {
  const handleResize = () => {
    const cssRoot = document.documentElement
    cssRoot.style.setProperty('--dynamic-height', `${window.innerHeight}px`)
  }

  useEffect(() => {
    handleResize()
    window.addEventListener('resize', handleResize)
    return () => {
      window.removeEventListener('resize', handleResize)
    }
  }, deps)
}
