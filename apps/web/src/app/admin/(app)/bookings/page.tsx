"use client";

import { type AdminBookingRowDto, BOOKING_STATUS_LABELS, BOOKING_STATUSES } from "@gal/shared";
import { AdminList } from "@/components/admin-list";
import { BookingRow } from "@/components/booking-rows";

export default function AdminBookingsPage() {
  return (
    <AdminList<AdminBookingRowDto>
      title="Bookings"
      intro="Every booking on the platform, newest appointment first."
      path="/admin/bookings"
      searchLabel="Search by reference, client or firm"
      statuses={BOOKING_STATUSES}
      statusLabels={BOOKING_STATUS_LABELS}
      row={(booking) => (
        <BookingRow
          key={booking.id}
          booking={booking}
          base="/admin/bookings"
          firmName={booking.firm.name}
        />
      )}
    />
  );
}
