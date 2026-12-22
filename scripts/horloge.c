/*
 * The false clock of PostgreSQL for scripts/heures-simulees.sh: the true one, moved by OFFSET seconds (given when it is
 * compiled). Not libfaketime: it hands the true time to whatever runs while a call of its own waits, such as epoll_wait().
 * PostgreSQL waits there for its clients, and its timers (SIGALRM) read the clock at that very moment: at a simulated
 * instant in the past, a transaction idle for a second was cut as idle for 30 s (25P03, then answers 500); at one in the
 * future, no timeout ever came. Here nothing is kept between two calls, so a signal handler reads the same time as the rest.
 */
#define _GNU_SOURCE
#include <sys/syscall.h>
#include <sys/time.h>
#include <time.h>
#include <unistd.h>

#ifndef OFFSET
#error "OFFSET: seconds between the true time and the simulated one"
#endif

int clock_gettime(clockid_t clock, struct timespec *now) {
  int result = (int)syscall(SYS_clock_gettime, clock, now);
  /* The monotonic clocks stay true: durations are not simulated. */
  if (result == 0 && (clock == CLOCK_REALTIME || clock == CLOCK_REALTIME_COARSE)) now->tv_sec += (OFFSET);
  return result;
}

int gettimeofday(struct timeval *restrict now, void *restrict zone) {
  struct timespec precise;
  (void)zone;
  if (clock_gettime(CLOCK_REALTIME, &precise) != 0) return -1;
  now->tv_sec = precise.tv_sec;
  now->tv_usec = precise.tv_nsec / 1000;
  return 0;
}

time_t time(time_t *now) {
  struct timespec precise;
  if (clock_gettime(CLOCK_REALTIME, &precise) != 0) return (time_t)-1;
  if (now) *now = precise.tv_sec;
  return precise.tv_sec;
}
