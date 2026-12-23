import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppConfigProvider } from './lib/config';
import { AuthProvider } from './lib/auth';
import { CartProvider } from './lib/cart';
import { SocketProvider } from './lib/socket';
import { ToastProvider } from './lib/toast';
import { CustomerLayout } from './components/CustomerLayout';
import { GuestOnly, ProtectedRoute } from './components/ProtectedRoute';
import { PageLoader } from './components/ui';

/* ----------------------------- Customer pages ----------------------------- */
const AuthPage = lazy(() => import('./pages/customer/Auth'));
const HomePage = lazy(() => import('./pages/customer/Home'));
const RestaurantPage = lazy(() => import('./pages/customer/Restaurant'));
const CheckoutPage = lazy(() => import('./pages/customer/Checkout'));
const PaymentReturnPage = lazy(() => import('./pages/customer/PaymentReturn'));
const OrderTrackingPage = lazy(() => import('./pages/customer/OrderTracking'));
const OrdersPage = lazy(() => import('./pages/customer/Orders'));
const FavouritesPage = lazy(() => import('./pages/customer/Favourites'));
const NotificationsPage = lazy(() => import('./pages/customer/Notifications'));
const SupportPage = lazy(() => import('./pages/customer/Support'));
const AccountPage = lazy(() => import('./pages/customer/Account'));
const AddressesPage = lazy(() => import('./pages/customer/Addresses'));
const PartnersPage = lazy(() => import('./pages/customer/Partners'));
const ParcelPage = lazy(() => import('./pages/customer/Parcel'));
const NotFoundPage = lazy(() => import('./pages/NotFound'));

/* ---------------------------- Restaurant portal --------------------------- */
const RestaurantApplyPage = lazy(() => import('./pages/restaurant/RestaurantApply'));
const RestaurantPortal = lazy(() => import('./pages/restaurant/RestaurantPortal'));
const RestaurantOrders = lazy(() => import('./pages/restaurant/Orders'));
const RestaurantMenu = lazy(() => import('./pages/restaurant/Menu'));
const RestaurantInsights = lazy(() => import('./pages/restaurant/Insights'));
const RestaurantSettings = lazy(() => import('./pages/restaurant/Settings'));

/* ------------------------------ Rider portal ------------------------------ */
const DriverApply = lazy(() => import('./pages/driver/DriverApply'));
const DriverPortal = lazy(() => import('./pages/driver/DriverPortal'));
const DriverDashboard = lazy(() => import('./pages/driver/Dashboard'));
const DriverEarningsPage = lazy(() => import('./pages/driver/Earnings'));
const DriverHistoryPage = lazy(() => import('./pages/driver/History'));
const DriverProfilePage = lazy(() => import('./pages/driver/Profile'));

/* ------------------------------ Admin portal ------------------------------ */
const AdminPortal = lazy(() => import('./pages/admin/AdminPortal'));
const AdminOverviewPage = lazy(() => import('./pages/admin/Overview'));
const AdminOrdersPage = lazy(() => import('./pages/admin/Orders'));
const AdminRestaurantsPage = lazy(() => import('./pages/admin/Restaurants'));
const AdminDriversPage = lazy(() => import('./pages/admin/Drivers'));
const AdminUsersPage = lazy(() => import('./pages/admin/Users'));
const AdminComplaintsPage = lazy(() => import('./pages/admin/Complaints'));
const AdminPaymentsPage = lazy(() => import('./pages/admin/Payments'));
const AdminPayoutsPage = lazy(() => import('./pages/admin/Payouts'));
const AdminLedgerPage = lazy(() => import('./pages/admin/Ledger'));
const AdminReportsPage = lazy(() => import('./pages/admin/Reports'));
const AdminCitiesPage = lazy(() => import('./pages/admin/Cities'));
const AdminVouchersPage = lazy(() => import('./pages/admin/Vouchers'));
const AdminCampaignsPage = lazy(() => import('./pages/admin/Campaigns'));
const AdminAuditPage = lazy(() => import('./pages/admin/Audit'));
const AdminConfigPage = lazy(() => import('./pages/admin/Config'));

/** Suspense boundary sized for in-layout pages (keeps the shell mounted) or full-screen pages. */
function withSuspense(node: ReactNode, full = false) {
  return (
    <Suspense
      fallback={
        <div className={full ? 'grid min-h-screen place-items-center bg-cream-100' : 'grid min-h-[55vh] place-items-center'}>
          <PageLoader label="Loading Zimbabwe Super App…" />
        </div>
      }
    >
      {node}
    </Suspense>
  );
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  return (
    <BrowserRouter>
      <ScrollToTop />
      <ToastProvider>
        <AppConfigProvider>
          <AuthProvider>
            <SocketProvider>
              <CartProvider>
                <Routes>
                  {/* ------------------------------ Auth ------------------------------ */}
                  <Route
                    path="/login"
                    element={withSuspense(
                      <GuestOnly>
                        <AuthPage initialMode="login" />
                      </GuestOnly>,
                      true,
                    )}
                  />
                  <Route
                    path="/register"
                    element={withSuspense(
                      <GuestOnly>
                        <AuthPage initialMode="register" />
                      </GuestOnly>,
                      true,
                    )}
                  />

                  {/* --------------------- Partner / rider applications --------------------- */}
                  <Route
                    path="/restaurant/apply"
                    element={withSuspense(
                      <ProtectedRoute roles={['customer', 'restaurant_owner']}>
                        <RestaurantApplyPage />
                      </ProtectedRoute>,
                      true,
                    )}
                  />
                  <Route
                    path="/rider/apply"
                    element={withSuspense(
                      <ProtectedRoute roles={['customer', 'driver']}>
                        <DriverApply />
                      </ProtectedRoute>,
                      true,
                    )}
                  />

                  {/* --------------------------- Restaurant portal --------------------------- */}
                  <Route
                    path="/restaurant"
                    element={
                      <ProtectedRoute roles={['restaurant_owner', 'restaurant_staff']}>
                        {withSuspense(<RestaurantPortal />, true)}
                      </ProtectedRoute>
                    }
                  >
                    <Route index element={<Navigate to="/restaurant/orders" replace />} />
                    <Route path="orders" element={withSuspense(<RestaurantOrders />)} />
                    <Route path="menu" element={withSuspense(<RestaurantMenu />)} />
                    <Route path="insights" element={withSuspense(<RestaurantInsights />)} />
                    <Route path="settings" element={withSuspense(<RestaurantSettings />)} />
                    <Route path="*" element={<Navigate to="/restaurant/orders" replace />} />
                  </Route>

                  {/* ------------------------------ Rider portal ------------------------------ */}
                  <Route
                    path="/rider"
                    element={
                      <ProtectedRoute roles={['driver']}>
                        {withSuspense(<DriverPortal />, true)}
                      </ProtectedRoute>
                    }
                  >
                    <Route index element={withSuspense(<DriverDashboard />)} />
                    <Route path="earnings" element={withSuspense(<DriverEarningsPage />)} />
                    <Route path="history" element={withSuspense(<DriverHistoryPage />)} />
                    <Route path="profile" element={withSuspense(<DriverProfilePage />)} />
                    <Route path="*" element={<Navigate to="/rider" replace />} />
                  </Route>

                  {/* ------------------------------ Admin portal ------------------------------ */}
                  <Route
                    path="/admin"
                    element={
                      <ProtectedRoute roles={['admin']}>
                        {withSuspense(<AdminPortal />, true)}
                      </ProtectedRoute>
                    }
                  >
                    <Route index element={withSuspense(<AdminOverviewPage />)} />
                    <Route path="orders" element={withSuspense(<AdminOrdersPage />)} />
                    <Route path="restaurants" element={withSuspense(<AdminRestaurantsPage />)} />
                    <Route path="drivers" element={withSuspense(<AdminDriversPage />)} />
                    <Route path="users" element={withSuspense(<AdminUsersPage />)} />
                    <Route path="complaints" element={withSuspense(<AdminComplaintsPage />)} />
                    <Route path="payments" element={withSuspense(<AdminPaymentsPage />)} />
                    <Route path="payouts" element={withSuspense(<AdminPayoutsPage />)} />
                    <Route path="ledger" element={withSuspense(<AdminLedgerPage />)} />
                    <Route path="reports" element={withSuspense(<AdminReportsPage />)} />
                    <Route path="cities" element={withSuspense(<AdminCitiesPage />)} />
                    <Route path="vouchers" element={withSuspense(<AdminVouchersPage />)} />
                    <Route path="campaigns" element={withSuspense(<AdminCampaignsPage />)} />
                    <Route path="audit" element={withSuspense(<AdminAuditPage />)} />
                    <Route path="config" element={withSuspense(<AdminConfigPage />)} />
                    <Route path="*" element={<Navigate to="/admin" replace />} />
                  </Route>

                  {/* ------------------------------ Customer app ------------------------------ */}
                  <Route element={<CustomerLayout />}>
                    <Route index element={withSuspense(<HomePage />)} />
                    <Route path="restaurant/:slug" element={withSuspense(<RestaurantPage />)} />
                    <Route path="partners" element={withSuspense(<PartnersPage />)} />
                    <Route path="parcel" element={withSuspense(<ParcelPage />)} />
                    <Route path="support" element={withSuspense(<ProtectedRoute>{<SupportPage />}</ProtectedRoute>)} />
                    <Route
                      path="checkout"
                      element={withSuspense(
                        <ProtectedRoute>
                          <CheckoutPage />
                        </ProtectedRoute>,
                      )}
                    />
                    <Route
                      path="payment/return"
                      element={withSuspense(
                        <ProtectedRoute>
                          <PaymentReturnPage />
                        </ProtectedRoute>,
                      )}
                    />
                    <Route
                      path="orders"
                      element={withSuspense(
                        <ProtectedRoute>
                          <OrdersPage />
                        </ProtectedRoute>,
                      )}
                    />
                    <Route
                      path="orders/:id"
                      element={withSuspense(
                        <ProtectedRoute>
                          <OrderTrackingPage />
                        </ProtectedRoute>,
                      )}
                    />
                    <Route
                      path="favourites"
                      element={withSuspense(
                        <ProtectedRoute>
                          <FavouritesPage />
                        </ProtectedRoute>,
                      )}
                    />
                    <Route
                      path="notifications"
                      element={withSuspense(
                        <ProtectedRoute>
                          <NotificationsPage />
                        </ProtectedRoute>,
                      )}
                    />
                    <Route
                      path="addresses"
                      element={withSuspense(
                        <ProtectedRoute>
                          <AddressesPage />
                        </ProtectedRoute>,
                      )}
                    />
                    <Route
                      path="account"
                      element={withSuspense(
                        <ProtectedRoute>
                          <AccountPage />
                        </ProtectedRoute>,
                      )}
                    />
                    <Route path="*" element={withSuspense(<NotFoundPage />)} />
                  </Route>
                </Routes>
              </CartProvider>
            </SocketProvider>
          </AuthProvider>
        </AppConfigProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
