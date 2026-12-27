; Zero-based UTF-16 offsets for an id declaration. The identifier and tail
; are copied verbatim. Generated gaps have no source and map to column zero.
; The final point is included even when there is no tail.
(set-logic QF_LIA)
(define-fun project ((indent Int) (space Int) (name Int) (tail Int) (x Int)) Int
  (let ((src (+ indent 2 space)) (dst (+ indent 13 space)))
    (let ((last (+ dst name 15)))
      (ite (< x indent) x
        (ite (and (<= dst x) (< x (+ dst name))) (+ src (- x dst))
          (ite (and (<= last x) (<= x (+ last tail)))
            (+ src name (- x last)) 0))))))
(declare-const i Int)
(declare-const s Int)
(declare-const n Int)
(declare-const t Int)
(declare-const x Int)
(define-fun start () Int (+ i 2 s))
(define-fun finish () Int (+ start n t))
(assert (and (>= i 0) (> s 0) (> n 0) (>= t 0) (>= x 0)))
; Require a witness so inconsistent assumptions cannot turn the proof green.
(check-sat)
(push)
; The map is total and within bounds. Inserting eleven extra keyword units
; and fifteen suffix units preserves every copied source point, including EOL.
(assert (not (and
  (<= 0 (project i s n t x))
  (<= (project i s n t x) finish)
  (=> (< x i) (= (project i s n t x) x))
  (=> (and (<= start x) (< x (+ start n))) (= (project i s n t (+ x 11)) x))
  (=> (and (<= (+ start n) x) (<= x finish)) (= (project i s n t (+ x 26)) x))
  (=> (and (<= i x) (< x (+ start 11))) (= (project i s n t x) 0))
  (=> (and (<= (+ start n 11) x) (< x (+ start n 26))) (= (project i s n t x) 0)))))
(check-sat)
(pop)
