//! The readings a screen may give up (28/12/2026): a page left before its answer, a search typed further. The request then
//! stops where it is, and nothing more is downloaded for nobody. A change is never given up: it goes to its end.
use std::{
    collections::BTreeMap,
    future::{Future, poll_fn},
    pin::pin,
    task::Poll,
};

/// Those under way, by the window that asked and their number there. A window read again counts from one: each reading
/// has a number of its own here too, and takes back only what is its own.
pub struct Readings<Leave> {
    next: u64,
    asked: BTreeMap<(String, u32), (u64, Leave)>,
}

impl<Leave> Default for Readings<Leave> {
    fn default() -> Self {
        Self { next: 0, asked: BTreeMap::new() }
    }
}

impl<Leave> Readings<Leave> {
    /// A reading starts: `leave` tells it that nobody waits any more. Its own number comes back, for `end`.
    pub fn start(&mut self, window: &str, number: u32, leave: Leave) -> u64 {
        self.next += 1;
        self.asked.insert((window.to_owned(), number), (self.next, leave));
        self.next
    }

    /// Answered, or stopped: forgotten, unless another reading has taken its place since.
    pub fn end(&mut self, window: &str, number: u32, own: u64) {
        let name = (window.to_owned(), number);
        if self.asked.get(&name).is_some_and(|(kept, _)| *kept == own) {
            self.asked.remove(&name);
        }
    }

    /// The window no longer waits for it: how to tell it, when it is still under way.
    pub fn leave(&mut self, window: &str, number: u32) -> Option<Leave> {
        self.asked.remove(&(window.to_owned(), number)).map(|(_, leave)| leave)
    }
}

/// The answer, unless whoever asked leaves first. Nobody left to say so (`left` fails: another reading took its number):
/// the answer is awaited as if it could not be given up.
pub async fn unless_left<Answer, Gone>(asking: impl Future<Output = Answer>, left: impl Future<Output = Result<(), Gone>>) -> Option<Answer> {
    let (mut asking, mut left) = (pin!(asking), pin!(left));
    let mut alone = false;
    poll_fn(|context| {
        if let Poll::Ready(answer) = asking.as_mut().poll(context) {
            return Poll::Ready(Some(answer));
        }
        if !alone {
            match left.as_mut().poll(context) {
                Poll::Ready(Ok(())) => return Poll::Ready(None),
                Poll::Ready(Err(_)) => alone = true,
                Poll::Pending => {}
            }
        }
        Poll::Pending
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        future::{pending, ready},
        pin::Pin,
        task::{Context, Waker},
    };

    /// What a future says when it is asked once more, without waiting.
    fn asked_again<Answer>(future: &mut Pin<&mut impl Future<Output = Answer>>) -> Option<Answer> {
        match future.as_mut().poll(&mut Context::from_waker(Waker::noop())) {
            Poll::Ready(answer) => Some(answer),
            Poll::Pending => None,
        }
    }

    #[test]
    fn gives_the_answer_or_stops_when_the_screen_leaves() {
        let never = pending::<Result<(), ()>>;
        assert_eq!(asked_again(&mut pin!(unless_left(ready(7), never()))), Some(Some(7)));
        assert_eq!(asked_again(&mut pin!(unless_left(pending::<u8>(), ready(Ok::<(), ()>(()))))), Some(None));
        // Both at once: the answer is there, it is given.
        assert_eq!(asked_again(&mut pin!(unless_left(ready(7), ready(Ok::<(), ()>(()))))), Some(Some(7)));
    }

    #[test]
    fn waits_for_the_answer_when_nobody_can_leave_any_more() {
        let mut waiting = pin!(unless_left(pending::<u8>(), ready(Err::<(), ()>(()))));
        assert_eq!(asked_again(&mut waiting), None);
        // Asked again, what failed is not: a future that has answered must not be asked twice.
        assert_eq!(asked_again(&mut waiting), None);
    }

    #[test]
    fn tells_a_reading_to_stop_once_and_only_while_it_is_under_way() {
        let mut readings = Readings::default();
        let own = readings.start("main", 1, "first");
        assert_eq!(readings.leave("dossier-c-1", 1), None);
        assert_eq!(readings.leave("main", 2), None);
        assert_eq!(readings.leave("main", 1), Some("first"));
        assert_eq!(readings.leave("main", 1), None);
        readings.end("main", 1, own);
        let own = readings.start("main", 3, "third");
        readings.end("main", 3, own);
        assert_eq!(readings.leave("main", 3), None);
    }

    #[test]
    fn keeps_the_reading_that_took_the_number_of_another() {
        // The window was read again while its first reading was under way: it counts from one again.
        let mut readings = Readings::default();
        let before = readings.start("recherche", 1, "before");
        let after = readings.start("recherche", 1, "after");
        assert_ne!(before, after);
        readings.end("recherche", 1, before);
        assert_eq!(readings.leave("recherche", 1), Some("after"));
        readings.end("recherche", 1, after);
        assert_eq!(readings.leave("recherche", 1), None);
    }
}
