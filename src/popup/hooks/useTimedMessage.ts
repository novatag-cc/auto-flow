// A message that clears itself. Runs in the extension pages.
import {useEffect, useState} from "react"

/** A message state that goes back to null after ms (a number, or one per message), counted again
 * from every new message. */
export function useTimedMessage<T>(ms: number | ((message: T) => number)): [T | null, (message: T | null) => void] {
    const [message, setMessage] = useState<T | null>(null)
    useEffect(() => {
        if (!message) return
        const timer = setTimeout(() => setMessage(null), typeof ms === "function" ? ms(message) : ms)
        return () => clearTimeout(timer)
    }, [message])
    return [message, setMessage]
}
